/**
 * In-memory event store and session state engine.
 *
 * This is the core of the service. It stores raw events and maintains a
 * "materialized" session state that is updated incrementally on each event.
 * Think of updateSessionState() as an event reducer — it takes the current
 * state and an event, and produces the next state.
 *
 * Why materialized state?
 *   Without it, every query (active count, session details) would need to
 *   replay the full event history to derive the current state — O(n) per query.
 *   With materialized state, queries are O(1) per session.
 *
 * Data structures:
 *   eventStore         — Map<eventId, WatchEvent[]>  raw events grouped by content
 *   sessionStateStore  — Map<sessionId, SessionState> precomputed session metadata
 *   eventSessionIndex  — Map<eventId, Set<sessionId>> reverse index for fast lookups
 */
import { SessionDetails } from "./models/SessionDetails";
import { SessionState } from "./models/SessionState";
import { EventType } from "./models/WatchEvent";
import type { WatchEvent } from "./models/WatchEvent";

/**
 * Heartbeat timeout threshold.
 *
 * The player SDK sends heartbeats every ~30 seconds. We allow a 50% grace
 * period (45s) to account for network jitter before declaring a session stale.
 * This directly affects the "real-time" accuracy Product cares about —
 * at worst, a dropped viewer is reflected 15 seconds late.
 */
const HEARTBEAT_TIMEOUT_MS = 45_000;

// Primary store: all raw events grouped by the content eventId (the sporting event).
// This grouping supports the "events for this broadcast" access pattern.
const eventStore = new Map<string, WatchEvent[]>();

// Materialized session metadata — updated on every incoming event.
// Holds the derived state (active/paused/inactive), timing info, and counters.
const sessionStateStore = new Map<string, SessionState>();

// Reverse index: maps a content eventId to the set of sessionIds watching it.
// Without this, getActiveSessionCount() would scan ALL sessions across ALL events.
const eventSessionIndex = new Map<string, Set<string>>();

/**
 * Update the materialized session state based on an incoming event.
 *
 * This is the event reducer. Each event type modifies specific fields:
 *   - start:       records the session start time
 *   - heartbeat:   updates the last-seen heartbeat timestamp
 *   - pause:       marks the moment the user paused (for duration tracking)
 *   - resume:      calculates the pause duration and clears the pause marker
 *   - buffer_end:  flags the session as having completed a buffer cycle
 *   - end:         closes any open pause and marks the session as ended
 *   - seek, quality_change, buffer_start: no state mutation needed
 *
 * Guard clauses (e.g., pausedSince === null check) prevent duplicate events
 * from corrupting the accumulated pause duration.
 */
function updateSessionState(event: WatchEvent): void {
  const ts = new Date(event.eventTimestamp).getTime();
  let state = sessionStateStore.get(event.sessionId);

  if (!state) {
    state = {
      sessionId: event.sessionId,
      eventId: event.eventId,
      userId: event.userId,
      startTime: ts,
      lastEventTime: ts,
      lastHeartbeat: null,
      pausedSince: null,
      totalPausedMs: 0,
      hasEnd: false,
      hasBufferEnd: false,
      eventsReceived: 0,
    };
    sessionStateStore.set(event.sessionId, state);

    // Register this session in the reverse index for its content event
    const sessions = eventSessionIndex.get(event.eventId) ?? new Set();
    sessions.add(event.sessionId);
    eventSessionIndex.set(event.eventId, sessions);
  }

  state.lastEventTime = ts;
  state.eventsReceived++;

  switch (event.eventType) {
    case EventType.START:
      state.startTime = ts;
      break;

    case EventType.HEARTBEAT:
      state.lastHeartbeat = ts;
      break;

    case EventType.PAUSE:
      // Only record if not already paused — prevents double-pause from inflating duration
      if (state.pausedSince === null) {
        state.pausedSince = ts;
      }
      break;

    case EventType.RESUME:
      // Only accumulate if there's an open pause to close
      if (state.pausedSince !== null) {
        state.totalPausedMs += ts - state.pausedSince;
        state.pausedSince = null;
      }
      break;

    case EventType.BUFFER_END:
      // Signals the buffer completed. Combined with an expired heartbeat,
      // this indicates the user likely left during buffering.
      state.hasBufferEnd = true;
      break;

    case EventType.END:
      // Session is over. Close any open pause so the total paused time is accurate.
      if (state.pausedSince !== null) {
        state.totalPausedMs += ts - state.pausedSince;
        state.pausedSince = null;
      }
      state.hasEnd = true;
      break;
  }
}

/**
 * Ingest a watch event.
 *
 * Stores the raw event (grouped by content eventId) and updates the
 * materialized session state. Both writes are synchronous and in-memory,
 * so the event is immediately queryable — no async lag.
 */
export function saveEvent(event: WatchEvent): void {
  const existing = eventStore.get(event.eventId) ?? [];
  existing.push(event);
  eventStore.set(event.eventId, existing);
  updateSessionState(event);
}

/** Reset all stores. Only used in tests for isolation between test cases. */
export function clearStore(): void {
  eventStore.clear();
  sessionStateStore.clear();
  eventSessionIndex.clear();
}

/** Retrieve all raw events for a given content eventId. */
export function getEvents(eventId: string): WatchEvent[] {
  return eventStore.get(eventId) ?? [];
}

/** Expose the full event store (used by aggregate analytics). */
export function getAllEvents(): Map<string, WatchEvent[]> {
  return eventStore;
}

/**
 * Calculate active watch time (ms) for a single session.
 *
 * Formula: (lastEventTime - startTime) - totalPausedTime
 *
 * Buffer time (buffer_start → buffer_end) is intentionally included because
 * the user is still engaged and waiting for content to load.
 *
 * If the session is currently paused, the unclosed pause duration is added
 * to the total so the active time doesn't over-count.
 */
export function getSessionActiveWatchTime(eventId: string, sessionId: string): number {
  const state = sessionStateStore.get(sessionId);
  if (!state || state.eventId !== eventId) return 0;

  const endTime = state.lastEventTime;
  const totalTime = endTime - state.startTime;

  let pausedMs = state.totalPausedMs;
  // If currently paused, include the unclosed pause duration up to the last known event
  if (state.pausedSince !== null) {
    pausedMs += endTime - state.pausedSince;
  }

  return Math.max(0, totalTime - pausedMs);
}

/**
 * Sum active watch time across all sessions for a content event.
 * Uses the eventSessionIndex to avoid scanning unrelated sessions.
 */
export function getTotalActiveWatchTime(eventId: string): number {
  const sessionIds = eventSessionIndex.get(eventId);
  if (!sessionIds) return 0;

  let total = 0;
  for (const sessionId of sessionIds) {
    total += getSessionActiveWatchTime(eventId, sessionId);
  }
  return total;
}

/**
 * Count currently active sessions for a content event.
 *
 * A session is active when ALL of these are true:
 *   1. No "end" event received (viewer hasn't explicitly stopped)
 *   2. No terminal "buffer_end" (viewer didn't drop off during buffering)
 *   3. Last heartbeat is within 45 seconds of now (viewer is still alive)
 *
 * Note: sessions with no heartbeat yet (only a "start") are counted as active —
 * the first heartbeat arrives ~30s after start, so we don't want a 30s blind spot.
 */
export function getActiveSessionCount(eventId: string): number {
  const sessionIds = eventSessionIndex.get(eventId);
  if (!sessionIds) return 0;

  const now = Date.now();
  let count = 0;

  for (const sessionId of sessionIds) {
    const state = sessionStateStore.get(sessionId);
    if (!state) continue;
    if (state.hasEnd) continue;
    if (state.hasBufferEnd) continue;
    // Only check heartbeat if we've received at least one — new sessions
    // that just sent "start" haven't had a chance to heartbeat yet
    if (state.lastHeartbeat && now - state.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) continue;
    count++;
  }

  return count;
}

/**
 * Derive the human-readable session state from materialized data.
 *
 * State machine:
 *   - "inactive": session ended explicitly, OR heartbeat expired while paused/buffered
 *   - "paused":   user paused and heartbeat is still fresh
 *   - "active":   user is watching and heartbeat is fresh (or hasn't arrived yet)
 *
 * The heartbeat expiration check uses Date.now(), which means this function
 * is time-dependent — the same session can transition from "paused" to "inactive"
 * without any new events, just by the passage of time.
 */
function getCurrentState(state: SessionState): "active" | "paused" | "inactive" {
  if (state.hasEnd) return "inactive";

  const heartbeatExpired = state.lastHeartbeat
    ? Date.now() - state.lastHeartbeat > HEARTBEAT_TIMEOUT_MS
    : false;

  // buffer_end + expired heartbeat = user dropped off during buffering
  if (state.hasBufferEnd && heartbeatExpired) return "inactive";

  const isPaused = state.pausedSince !== null;

  // paused + expired heartbeat = user left while paused
  if (isPaused && heartbeatExpired) return "inactive";

  return isPaused ? "paused" : "active";
}

/**
 * Build the full session details response for a given sessionId.
 *
 * Combines materialized state (O(1) lookup) with the raw event list
 * (filtered and sorted by timestamp). The raw events are included so
 * the caller can see the full timeline of what happened in the session.
 *
 * Returns null if the sessionId has never been seen.
 */
export function getSessionDetails(sessionId: string): SessionDetails | null {
  const state = sessionStateStore.get(sessionId);
  if (!state) return null;

  const events = eventStore.get(state.eventId);
  if (!events) return null;

  // Filter to just this session's events (the eventStore groups by content eventId,
  // which may contain events from many sessions) and sort chronologically
  const sessionEvents = events
    .filter((e) => e.sessionId === sessionId)
    .sort((a, b) => new Date(a.eventTimestamp).getTime() - new Date(b.eventTimestamp).getTime());

  return {
    sessionId,
    eventId: state.eventId,
    userId: state.userId,
    currentState: getCurrentState(state),
    durationMs: state.lastEventTime - state.startTime,
    activeWatchTimeMs: getSessionActiveWatchTime(state.eventId, sessionId),
    eventsReceived: state.eventsReceived,
    events: sessionEvents,
  };
}

/**
 * Service-level metrics for the stats endpoint.
 *
 * Provides a quick snapshot of what the service is tracking — useful for
 * operations to verify data is flowing and for debugging.
 */
export function getStats(): {
  totalEvents: number;
  totalSessions: number;
  totalContentEvents: number;
  uptime: number;
} {
  let totalEvents = 0;
  for (const events of eventStore.values()) {
    totalEvents += events.length;
  }

  return {
    totalEvents,
    totalSessions: sessionStateStore.size,
    totalContentEvents: eventSessionIndex.size,
    uptime: process.uptime(),
  };
}
