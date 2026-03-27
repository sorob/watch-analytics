import { SessionDetails } from "./models/SessionDetails";
import { SessionState } from "./models/SessionState";
import { EventType } from "./models/WatchEvent";
import type { WatchEvent } from "./models/WatchEvent";

// Session is stale if last heartbeat exceeds this threshold
const HEARTBEAT_TIMEOUT_MS = 45_000;

// In-memory store: eventId -> list of watch events (across all sessions)
// sessionStateStore: sessionId -> precomputed metadata updated on each event
const eventStore = new Map<string, WatchEvent[]>();
const sessionStateStore = new Map<string, SessionState>();

/**
 * Update materialized session state based on the incoming event.
 * Called on every saveEvent — keeps queries O(1).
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
      if (state.pausedSince === null) {
        state.pausedSince = ts;
      }
      break;
    case EventType.RESUME:
      if (state.pausedSince !== null) {
        state.totalPausedMs += ts - state.pausedSince;
        state.pausedSince = null;
      }
      break;
    case EventType.BUFFER_END:
      state.hasBufferEnd = true;
      break;
    case EventType.END:
      // Close any open pause period
      if (state.pausedSince !== null) {
        state.totalPausedMs += ts - state.pausedSince;
        state.pausedSince = null;
      }
      state.hasEnd = true;
      break;
  }
}

/**
 * Append an event to the store, grouped by eventId, and update materialized session state
 * @param event
 */
export function saveEvent(event: WatchEvent): void {
  const existing = eventStore.get(event.eventId) ?? [];
  existing.push(event);
  eventStore.set(event.eventId, existing);
  updateSessionState(event);
}

// Clear the store (used for testing)
export function clearStore(): void {
  eventStore.clear();
  sessionStateStore.clear();
}

/**
 * Get all events for a given eventId
 * @param eventId
 * @returns
 */
export function getEvents(eventId: string): WatchEvent[] {
  return eventStore.get(eventId) ?? [];
}

/**
 * Get the full event store
 * @returns
 */
export function getAllEvents(): Map<string, WatchEvent[]> {
  return eventStore;
}

/**
 * Active watch time (ms) for a session: total duration minus pause periods (buffer time counts as active).
 * Uses materialized state for O(1) lookup.
 * @param eventId
 * @param sessionId
 * @returns
 */
export function getSessionActiveWatchTime(eventId: string, sessionId: string): number {
  const state = sessionStateStore.get(sessionId);
  if (!state || state.eventId !== eventId) return 0;

  const endTime = state.lastEventTime;
  const totalTime = endTime - state.startTime;

  // If still paused, add unclosed pause duration
  let pausedMs = state.totalPausedMs;
  if (state.pausedSince !== null) {
    pausedMs += endTime - state.pausedSince;
  }

  return Math.max(0, totalTime - pausedMs);
}

/**
 * Sum of active watch time across all sessions for an event
 * @param eventId
 * @returns
 */
export function getTotalActiveWatchTime(eventId: string): number {
  let total = 0;
  for (const state of sessionStateStore.values()) {
    if (state.eventId === eventId) {
      total += getSessionActiveWatchTime(eventId, state.sessionId);
    }
  }
  return total;
}

/**
 * Count sessions that are active: no end event, no buffer_end, and heartbeat within timeout.
 * Uses materialized state for O(1) per-session check.
 * @param eventId
 * @returns
 */
export function getActiveSessionCount(eventId: string): number {
  const now = Date.now();
  let count = 0;

  for (const state of sessionStateStore.values()) {
    if (state.eventId !== eventId) continue;
    if (state.hasEnd) continue;
    if (state.hasBufferEnd) continue;
    if (state.lastHeartbeat && now - state.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) continue;

    count++;
  }

  return count;
}

/**
 * Derive session state from materialized state: inactive, paused, or active
 */
function getCurrentState(state: SessionState): "active" | "paused" | "inactive" {
  if (state.hasEnd) return "inactive";

  const heartbeatExpired = state.lastHeartbeat
    ? Date.now() - state.lastHeartbeat > HEARTBEAT_TIMEOUT_MS
    : false;

  if (state.hasBufferEnd && heartbeatExpired) return "inactive";

  const isPaused = state.pausedSince !== null;

  if (isPaused && heartbeatExpired) return "inactive";

  return isPaused ? "paused" : "active";
}

/**
 * Lookup session by sessionId; returns state, duration, active time, and events.
 * State and metrics come from materialized state (O(1)), events are fetched from the event store.
 * @param sessionId
 * @returns
 */
export function getSessionDetails(sessionId: string): SessionDetails | null {
  const state = sessionStateStore.get(sessionId);
  if (!state) return null;

  const events = eventStore.get(state.eventId);
  if (!events) return null;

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
