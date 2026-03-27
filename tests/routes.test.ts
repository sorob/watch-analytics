import request from "supertest";
import app from "../src/app";
import { clearStore } from "../src/store";

beforeEach(() => {
  clearStore();
});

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
});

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
});
