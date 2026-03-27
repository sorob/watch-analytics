/**
 * Unit tests for the in-memory store and session state engine.
 *
 * These tests exercise the core business logic directly (without HTTP),
 * focusing on:
 *   - Session state machine transitions (active → paused → active → inactive)
 *   - Active session count accuracy under various scenarios
 *   - Active watch time calculation with pause periods
 *   - Edge cases: sessions with no start, duplicate pauses, etc.
 *
 * Note on time-dependent tests:
 *   getActiveSessionCount() and getSessionDetails() use Date.now() internally
 *   to check heartbeat freshness. We mock Date.now() where needed so tests
 *   don't depend on wall clock timing.
 */
import {
  saveEvent,
  clearStore,
  getActiveSessionCount,
  getSessionDetails,
  getSessionActiveWatchTime,
  getTotalActiveWatchTime,
} from "../src/store";
import type { WatchEvent } from "../src/models/WatchEvent";
import { EventType } from "../src/models/WatchEvent";

beforeEach(() => {
  clearStore();
  jest.restoreAllMocks();
});

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Build a WatchEvent with sensible defaults. Override any field via the partial.
 *
 * Note: top-level eventId and payload.eventId are both set to the content event
 * identifier. In the PRD example these are different (top-level is a UUID), but
 * the store groups events by the top-level eventId — so in this codebase,
 * the top-level eventId IS the content event (matching the mock data script behavior).
 */
function makeEvent(overrides: Partial<WatchEvent> & { eventTimestamp: string }): WatchEvent {
  return {
    sessionId: "sess-001",
    userId: "user-100",
    eventType: EventType.START,
    eventId: "event-wrestling-finals",
    receivedAt: overrides.eventTimestamp,
    payload: {
      eventId: "event-wrestling-finals",
      position: 0,
      quality: "1080p",
    },
    ...overrides,
  };
}

/** Shorthand: create a timestamp offset from a base time (ms) as ISO string */
function tsAt(baseMs: number, offsetMs: number): string {
  return new Date(baseMs + offsetMs).toISOString();
}

// Base timestamp: 2026-02-10T19:32:15.000Z
const BASE_MS = new Date("2026-02-10T19:32:15.000Z").getTime();

// ─── Session State Transitions ──────────────────────────────────────────────

describe("session state transitions", () => {
  it("should be 'active' after a start event", () => {
    // Pin Date.now() just after the start event so heartbeat hasn't expired
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 1000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));

    const details = getSessionDetails("sess-001");
    expect(details).not.toBeNull();
    expect(details!.currentState).toBe("active");
  });

  it("should transition to 'paused' when a pause event arrives", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 31_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 31_000),
    }));

    const details = getSessionDetails("sess-001");
    expect(details!.currentState).toBe("paused");
  });

  it("should transition back to 'active' after resume", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 45_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 45_000),
    }));

    const details = getSessionDetails("sess-001");
    expect(details!.currentState).toBe("active");
  });

  it("should be 'inactive' after an end event", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 120_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 120_000),
    }));

    const details = getSessionDetails("sess-001");
    expect(details!.currentState).toBe("inactive");
  });

  it("should be 'inactive' when paused and heartbeat expires", () => {
    // Heartbeat at 30s, pause at 35s, then time advances past 45s timeout
    const lastHeartbeat = BASE_MS + 30_000;
    jest.spyOn(Date, "now").mockReturnValue(lastHeartbeat + 46_000); // 76s total

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 35_000),
    }));

    const details = getSessionDetails("sess-001");
    expect(details!.currentState).toBe("inactive");
  });

  it("should be 'inactive' when buffer_end received and heartbeat expires", () => {
    const lastHeartbeat = BASE_MS + 30_000;
    jest.spyOn(Date, "now").mockReturnValue(lastHeartbeat + 46_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.BUFFER_START,
      eventTimestamp: tsAt(BASE_MS, 35_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.BUFFER_END,
      eventTimestamp: tsAt(BASE_MS, 40_000),
    }));

    const details = getSessionDetails("sess-001");
    expect(details!.currentState).toBe("inactive");
  });
});

// ─── Active Session Count ───────────────────────────────────────────────────

describe("getActiveSessionCount", () => {
  const contentEventId = "event-wrestling-finals";

  it("should return 0 for an unknown event", () => {
    expect(getActiveSessionCount("nonexistent-event")).toBe(0);
  });

  it("should count a freshly started session as active", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 1000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));

    expect(getActiveSessionCount(contentEventId)).toBe(1);
  });

  it("should not count a session after an end event", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 60_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    expect(getActiveSessionCount(contentEventId)).toBe(0);
  });

  it("should not count a session with an expired heartbeat", () => {
    const lastHeartbeat = BASE_MS + 30_000;
    // Advance time 46 seconds past the last heartbeat (beyond 45s timeout)
    jest.spyOn(Date, "now").mockReturnValue(lastHeartbeat + 46_000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));

    expect(getActiveSessionCount(contentEventId)).toBe(0);
  });

  it("should count multiple concurrent sessions correctly", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 35_000);

    // Session 1: active with recent heartbeat
    saveEvent(makeEvent({
      sessionId: "sess-001",
      eventTimestamp: tsAt(BASE_MS, 0),
    }));
    saveEvent(makeEvent({
      sessionId: "sess-001",
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));

    // Session 2: also active with recent heartbeat
    saveEvent(makeEvent({
      sessionId: "sess-002",
      userId: "user-200",
      eventTimestamp: tsAt(BASE_MS, 5_000),
    }));
    saveEvent(makeEvent({
      sessionId: "sess-002",
      userId: "user-200",
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 35_000),
    }));

    // Session 3: ended — should NOT be counted
    saveEvent(makeEvent({
      sessionId: "sess-003",
      userId: "user-300",
      eventTimestamp: tsAt(BASE_MS, 0),
    }));
    saveEvent(makeEvent({
      sessionId: "sess-003",
      userId: "user-300",
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));

    expect(getActiveSessionCount(contentEventId)).toBe(2);
  });

  it("should not count sessions from a different content event", () => {
    jest.spyOn(Date, "now").mockReturnValue(BASE_MS + 1000);

    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));

    // Query for a different event — should be 0
    expect(getActiveSessionCount("some-other-event")).toBe(0);
  });
});

// ─── Active Watch Time ──────────────────────────────────────────────────────

describe("active watch time calculation", () => {
  const contentEventId = "event-wrestling-finals";

  it("should equal total duration when no pauses occur", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    saveEvent(makeEvent({
      eventType: EventType.HEARTBEAT,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // 60 seconds of uninterrupted watching
    expect(getSessionActiveWatchTime(contentEventId, "sess-001")).toBe(60_000);
  });

  it("should subtract pause periods from total duration", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // Pause at 20s, resume at 30s = 10s paused
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Total 60s, paused 10s → 50s active
    expect(getSessionActiveWatchTime(contentEventId, "sess-001")).toBe(50_000);
  });

  it("should handle multiple pause/resume cycles", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // First pause: 10s-15s = 5s paused
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 10_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 15_000),
    }));
    // Second pause: 40s-50s = 10s paused
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 40_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 50_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Total 60s, paused 15s → 45s active
    expect(getSessionActiveWatchTime(contentEventId, "sess-001")).toBe(45_000);
  });

  it("should include buffer time as active (user is still engaged)", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // Buffer from 20s-30s — should NOT be subtracted
    saveEvent(makeEvent({
      eventType: EventType.BUFFER_START,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.BUFFER_END,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Full 60s should be active — buffer time is not deducted
    expect(getSessionActiveWatchTime(contentEventId, "sess-001")).toBe(60_000);
  });

  it("should account for an open (unclosed) pause at session end", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // Pause at 40s, never resume, end at 60s
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 40_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Total 60s, paused from 40s-60s = 20s paused → 40s active
    // Note: the END handler closes the open pause, so totalPausedMs = 20s
    expect(getSessionActiveWatchTime(contentEventId, "sess-001")).toBe(40_000);
  });
});

// ─── Total Active Watch Time (Aggregate) ────────────────────────────────────

describe("getTotalActiveWatchTime", () => {
  const contentEventId = "event-wrestling-finals";

  it("should sum active time across multiple sessions", () => {
    // Session 1: 60s active
    saveEvent(makeEvent({
      sessionId: "sess-001",
      eventTimestamp: tsAt(BASE_MS, 0),
    }));
    saveEvent(makeEvent({
      sessionId: "sess-001",
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Session 2: 30s active (started 10s later, watched 30s)
    saveEvent(makeEvent({
      sessionId: "sess-002",
      userId: "user-200",
      eventTimestamp: tsAt(BASE_MS, 10_000),
    }));
    saveEvent(makeEvent({
      sessionId: "sess-002",
      userId: "user-200",
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 40_000),
    }));

    // Total should be 60 + 30 = 90 seconds
    expect(getTotalActiveWatchTime(contentEventId)).toBe(90_000);
  });

  it("should return 0 for an unknown event", () => {
    expect(getTotalActiveWatchTime("nonexistent")).toBe(0);
  });
});

// ─── Edge Cases ─────────────────────────────────────────────────────────────

describe("edge cases", () => {
  it("should handle duplicate pause events without doubling pause time", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // Two consecutive pauses — the second should be ignored
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.PAUSE,
      eventTimestamp: tsAt(BASE_MS, 25_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 30_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Pause was from 20s-30s = 10s, not 20s+25s
    // Total 60s - 10s = 50s active
    expect(getSessionActiveWatchTime("event-wrestling-finals", "sess-001")).toBe(50_000);
  });

  it("should handle resume without a prior pause gracefully", () => {
    saveEvent(makeEvent({ eventTimestamp: tsAt(BASE_MS, 0) }));
    // Resume without any pause — should be ignored (no crash, no negative time)
    saveEvent(makeEvent({
      eventType: EventType.RESUME,
      eventTimestamp: tsAt(BASE_MS, 20_000),
    }));
    saveEvent(makeEvent({
      eventType: EventType.END,
      eventTimestamp: tsAt(BASE_MS, 60_000),
    }));

    // Full 60s should be active — the orphan resume is a no-op
    expect(getSessionActiveWatchTime("event-wrestling-finals", "sess-001")).toBe(60_000);
  });

  it("should return null for a nonexistent session", () => {
    expect(getSessionDetails("never-seen")).toBeNull();
  });

  it("should return 0 active watch time for a nonexistent session", () => {
    expect(getSessionActiveWatchTime("any-event", "never-seen")).toBe(0);
  });
});
