/**
 * API endpoint tests.
 *
 * Tests the HTTP layer (routes + validation) using Supertest against the
 * Express app. The store is cleared between tests for isolation.
 *
 * Coverage strategy:
 *   - POST /api/player/event: validation (reject bad data before it corrupts the store)
 *   - GET /api/sessions/:sessionId: state derivation via the API
 *   - GET /api/events/:eventId/active-sessions: concurrent viewer count accuracy
 *   - GET /health: liveness check
 */
import request from "supertest";
import app from "../src/app";
import { clearStore } from "../src/store";

beforeEach(() => {
  clearStore();
  jest.restoreAllMocks();
});

// ─── Shared Fixtures ────────────────────────────────────────────────────────

const validEvent = {
  sessionId: "sess-001",
  userId: "user-100",
  eventType: "start",
  eventId: "event-001",
  eventTimestamp: "2026-02-10T19:32:15.000Z",
  receivedAt: "2026-02-10T19:32:15.300Z",
  payload: {
    eventId: "event-001",
    position: 0,
    quality: "1080p",
  },
};

// ─── Health Check ───────────────────────────────────────────────────────────

describe("GET /health", () => {
  it("should return status ok with uptime", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(typeof res.body.uptime).toBe("number");
  });
});

// ─── Event Ingestion Validation ─────────────────────────────────────────────

describe("POST /api/player/event", () => {
  it("should accept a valid event and return 201", async () => {
    const res = await request(app).post("/api/player/event").send(validEvent);
    expect(res.status).toBe(201);
    expect(res.body.message).toBe("Event received");
    expect(res.body.eventId).toBe("event-001");
  });

  it("should return 400 when body is empty", async () => {
    const res = await request(app).post("/api/player/event").send({});
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Missing required fields/);
  });

  it("should return 400 when required fields are missing", async () => {
    const { sessionId, ...partial } = validEvent;
    const res = await request(app).post("/api/player/event").send(partial);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain("sessionId");
  });

  it("should return 400 for invalid eventType", async () => {
    const res = await request(app)
      .post("/api/player/event")
      .send({ ...validEvent, eventType: "invalid_type" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid eventType/);
  });

  it("should return 400 when payload is missing fields", async () => {
    const res = await request(app)
      .post("/api/player/event")
      .send({ ...validEvent, payload: { eventId: "e1" } });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/payload must contain/);
  });

  it("should return 400 when payload is not an object", async () => {
    const res = await request(app)
      .post("/api/player/event")
      .send({ ...validEvent, payload: "not-an-object" });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/payload must be an object/);
  });

  it("should accept all valid event types", async () => {
    const eventTypes = [
      "start", "heartbeat", "pause", "resume", "seek",
      "quality_change", "buffer_start", "buffer_end", "end",
    ];

    for (const eventType of eventTypes) {
      const res = await request(app)
        .post("/api/player/event")
        .send({ ...validEvent, eventType });
      expect(res.status).toBe(201);
    }
  });
});

// ─── Session Details ────────────────────────────────────────────────────────

describe("GET /api/sessions/:sessionId", () => {
  it("should return 404 for unknown session", async () => {
    const res = await request(app).get("/api/sessions/unknown-session");
    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Session not found");
  });

  it("should return session details after posting events", async () => {
    await request(app).post("/api/player/event").send(validEvent);
    await request(app)
      .post("/api/player/event")
      .send({
        ...validEvent,
        eventType: "heartbeat",
        eventTimestamp: "2026-02-10T19:32:45.000Z",
        receivedAt: "2026-02-10T19:32:45.300Z",
        payload: { ...validEvent.payload, position: 30 },
      });

    const res = await request(app).get("/api/sessions/sess-001");
    expect(res.status).toBe(200);
    expect(res.body.sessionId).toBe("sess-001");
    expect(res.body.eventId).toBe("event-001");
    expect(res.body.userId).toBe("user-100");
    expect(res.body.currentState).toBe("active");
    expect(res.body.eventsReceived).toBe(2);
    expect(res.body.events).toHaveLength(2);
    expect(res.body.durationMs).toBe(30000);
  });

  it("should return paused state when last event is pause", async () => {
    await request(app).post("/api/player/event").send(validEvent);
    await request(app)
      .post("/api/player/event")
      .send({
        ...validEvent,
        eventType: "pause",
        eventTimestamp: "2026-02-10T19:32:45.000Z",
        receivedAt: "2026-02-10T19:32:45.300Z",
        payload: { ...validEvent.payload, position: 30 },
      });

    const res = await request(app).get("/api/sessions/sess-001");
    expect(res.status).toBe(200);
    expect(res.body.currentState).toBe("paused");
  });

  it("should return inactive state when end event exists", async () => {
    await request(app).post("/api/player/event").send(validEvent);
    await request(app)
      .post("/api/player/event")
      .send({
        ...validEvent,
        eventType: "end",
        eventTimestamp: "2026-02-10T19:35:15.000Z",
        receivedAt: "2026-02-10T19:35:15.300Z",
        payload: { ...validEvent.payload, position: 180 },
      });

    const res = await request(app).get("/api/sessions/sess-001");
    expect(res.status).toBe(200);
    expect(res.body.currentState).toBe("inactive");
  });

  it("should include activeWatchTimeMs in the response", async () => {
    await request(app).post("/api/player/event").send(validEvent);
    await request(app)
      .post("/api/player/event")
      .send({
        ...validEvent,
        eventType: "end",
        eventTimestamp: "2026-02-10T19:35:15.000Z",
        receivedAt: "2026-02-10T19:35:15.300Z",
        payload: { ...validEvent.payload, position: 180 },
      });

    const res = await request(app).get("/api/sessions/sess-001");
    expect(res.status).toBe(200);
    // 3 minutes = 180,000ms of uninterrupted watching
    expect(res.body.activeWatchTimeMs).toBe(180000);
  });
});

// ─── Active Session Count ───────────────────────────────────────────────────

describe("GET /api/events/:eventId/active-sessions", () => {
  it("should return 0 for an event with no viewers", async () => {
    const res = await request(app).get("/api/events/nonexistent-event/active-sessions");
    expect(res.status).toBe(200);
    expect(res.body.eventId).toBe("nonexistent-event");
    expect(res.body.activeSessionCount).toBe(0);
  });

  it("should count a freshly started session as active", async () => {
    // Pin Date.now() close to the event timestamp so heartbeat hasn't expired
    jest.spyOn(Date, "now").mockReturnValue(new Date("2026-02-10T19:32:16.000Z").getTime());

    await request(app).post("/api/player/event").send(validEvent);

    const res = await request(app).get("/api/events/event-001/active-sessions");
    expect(res.body.activeSessionCount).toBe(1);
  });

  it("should not count an ended session", async () => {
    jest.spyOn(Date, "now").mockReturnValue(new Date("2026-02-10T19:35:20.000Z").getTime());

    await request(app).post("/api/player/event").send(validEvent);
    await request(app).post("/api/player/event").send({
      ...validEvent,
      eventType: "end",
      eventTimestamp: "2026-02-10T19:35:15.000Z",
      receivedAt: "2026-02-10T19:35:15.300Z",
      payload: { ...validEvent.payload, position: 180 },
    });

    const res = await request(app).get("/api/events/event-001/active-sessions");
    expect(res.body.activeSessionCount).toBe(0);
  });

  it("should correctly count multiple concurrent sessions for the same event", async () => {
    // Two viewers watching the same content, one ends
    jest.spyOn(Date, "now").mockReturnValue(new Date("2026-02-10T19:33:00.000Z").getTime());

    // Viewer 1: starts and heartbeats — active
    await request(app).post("/api/player/event").send(validEvent);
    await request(app).post("/api/player/event").send({
      ...validEvent,
      eventType: "heartbeat",
      eventTimestamp: "2026-02-10T19:32:45.000Z",
      receivedAt: "2026-02-10T19:32:45.300Z",
      payload: { ...validEvent.payload, position: 30 },
    });

    // Viewer 2: starts, heartbeats, then ends — inactive
    await request(app).post("/api/player/event").send({
      ...validEvent,
      sessionId: "sess-002",
      userId: "user-200",
    });
    await request(app).post("/api/player/event").send({
      ...validEvent,
      sessionId: "sess-002",
      userId: "user-200",
      eventType: "end",
      eventTimestamp: "2026-02-10T19:32:30.000Z",
      receivedAt: "2026-02-10T19:32:30.300Z",
      payload: { ...validEvent.payload, position: 15 },
    });

    const res = await request(app).get("/api/events/event-001/active-sessions");
    // Only viewer 1 should be active
    expect(res.body.activeSessionCount).toBe(1);
  });
});

// ─── Batch Event Ingestion ──────────────────────────────────────────────────

describe("POST /api/player/events (batch)", () => {
  it("should accept a valid batch and return 201 with count", async () => {
    const batch = [
      validEvent,
      {
        ...validEvent,
        sessionId: "sess-002",
        userId: "user-200",
        eventType: "start",
      },
    ];

    const res = await request(app).post("/api/player/events").send(batch);
    expect(res.status).toBe(201);
    expect(res.body.count).toBe(2);
    expect(res.body.message).toBe("Events received");
  });

  it("should return 400 when body is not an array", async () => {
    const res = await request(app).post("/api/player/events").send(validEvent);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/must be a JSON array/);
  });

  it("should return 400 for an empty array", async () => {
    const res = await request(app).post("/api/player/events").send([]);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/must not be empty/);
  });

  it("should reject the entire batch if any event is invalid (atomic)", async () => {
    const batch = [
      validEvent,
      { ...validEvent, eventType: "invalid_type" }, // bad event at index 1
    ];

    const res = await request(app).post("/api/player/events").send(batch);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Event at index 1/);

    // Verify the valid event at index 0 was NOT stored (atomic rejection)
    const sessionRes = await request(app).get("/api/sessions/sess-001");
    expect(sessionRes.status).toBe(404);
  });

  it("should make batch events immediately queryable", async () => {
    jest.spyOn(Date, "now").mockReturnValue(new Date("2026-02-10T19:32:50.000Z").getTime());

    const batch = [
      validEvent,
      {
        ...validEvent,
        eventType: "heartbeat",
        eventTimestamp: "2026-02-10T19:32:45.000Z",
        receivedAt: "2026-02-10T19:32:45.300Z",
        payload: { ...validEvent.payload, position: 30 },
      },
    ];

    await request(app).post("/api/player/events").send(batch);

    const res = await request(app).get("/api/sessions/sess-001");
    expect(res.status).toBe(200);
    expect(res.body.eventsReceived).toBe(2);
    expect(res.body.currentState).toBe("active");
  });
});

// ─── Stats Endpoint ─────────────────────────────────────────────────────────

describe("GET /api/stats", () => {
  it("should return zeroes when the store is empty", async () => {
    const res = await request(app).get("/api/stats");
    expect(res.status).toBe(200);
    expect(res.body.totalEvents).toBe(0);
    expect(res.body.totalSessions).toBe(0);
    expect(res.body.totalContentEvents).toBe(0);
    expect(typeof res.body.uptime).toBe("number");
  });

  it("should reflect ingested events accurately", async () => {
    // Two sessions for the same content event, 3 events total
    await request(app).post("/api/player/event").send(validEvent);
    await request(app).post("/api/player/event").send({
      ...validEvent,
      eventType: "heartbeat",
      eventTimestamp: "2026-02-10T19:32:45.000Z",
      receivedAt: "2026-02-10T19:32:45.300Z",
    });
    await request(app).post("/api/player/event").send({
      ...validEvent,
      sessionId: "sess-002",
      userId: "user-200",
    });

    const res = await request(app).get("/api/stats");
    expect(res.body.totalEvents).toBe(3);
    expect(res.body.totalSessions).toBe(2);
    expect(res.body.totalContentEvents).toBe(1);
  });
});
