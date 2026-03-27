/**
 * API route definitions and request validation.
 *
 * Endpoints:
 *   POST /api/player/event           — ingest a single watch event
 *   POST /api/player/events          — ingest a batch of watch events
 *   GET  /api/events/:eventId/active-sessions — concurrent viewer count
 *   GET  /api/sessions/:sessionId    — full session details
 *   GET  /api/stats                  — service-level metrics
 *
 * Validation is done at this boundary layer so the store can trust its inputs.
 * We intentionally avoid a validation library (zod/joi) to keep dependencies minimal
 * for this v1 prototype — the manual checks are straightforward enough.
 */
import { Router } from "express";
import type { Request, Response } from "express";
import { EventType } from "./models/WatchEvent";
import type { WatchEvent } from "./models/WatchEvent";
import { saveEvent, getActiveSessionCount, getSessionDetails, getStats } from "./store";

// Every field the player SDK is expected to send on each event
const REQUIRED_FIELDS: (keyof WatchEvent)[] = [
  "sessionId",
  "userId",
  "eventType",
  "eventId",
  "eventTimestamp",
  "receivedAt",
  "payload",
];

// Pre-compute valid event types from the enum so we don't rebuild on every request
const VALID_EVENT_TYPES = Object.values(EventType) as string[];

/**
 * Validate an incoming watch event body.
 *
 * Checks three layers:
 *   1. All required top-level fields are present
 *   2. eventType is a known enum value
 *   3. payload is an object with eventId (string), position (number), quality (string)
 *
 * @returns Error message string if invalid, null if valid
 */
function validateWatchEvent(body: unknown): string | null {
  if (!body || typeof body !== "object") {
    return "Request body must be a JSON object";
  }

  const obj = body as Record<string, unknown>;

  const missing = REQUIRED_FIELDS.filter((field) => !(field in obj));
  if (missing.length > 0) {
    return `Missing required fields: ${missing.join(", ")}`;
  }

  if (!VALID_EVENT_TYPES.includes(obj.eventType as string)) {
    return `Invalid eventType. Must be one of: ${VALID_EVENT_TYPES.join(", ")}`;
  }

  const payload = obj.payload;
  if (!payload || typeof payload !== "object") {
    return "payload must be an object";
  }

  const p = payload as Record<string, unknown>;
  if (!p.eventId || !p.quality || typeof p.position !== "number") {
    return "payload must contain eventId (string), position (number), and quality (string)";
  }

  return null;
}

const router = Router();

/**
 * POST /api/player/event
 *
 * Accepts a single watch event from the player SDK. Events are validated
 * then stored in-memory, grouped by the content eventId (the sporting event
 * being watched). Materialized session state is updated synchronously —
 * this means the event is immediately reflected in query endpoints.
 *
 * Returns 201 on success, 400 on validation failure.
 */
router.post("/player/event", (req: Request, res: Response) => {
  const error = validateWatchEvent(req.body);
  if (error) {
    res.status(400).json({ error });
    return;
  }

  const event: WatchEvent = req.body;
  saveEvent(event);
  res.status(201).json({ message: "Event received", eventId: event.eventId });
});

/**
 * GET /api/events/:eventId/active-sessions
 *
 * Returns the count of currently active watch sessions for a given sporting event.
 * This is the primary endpoint Product uses for the "concurrent viewers" dashboard.
 *
 * A session is considered active if:
 *   - No "end" event has been received
 *   - No terminal "buffer_end" has been received
 *   - Last heartbeat is within the 45-second timeout window
 *
 * Returns 0 (not 404) for unknown eventIds — the event may simply have no viewers yet.
 */
router.get("/events/:eventId/active-sessions", (req: Request<{ eventId: string }>, res: Response) => {
  const { eventId } = req.params;
  const count = getActiveSessionCount(eventId);
  res.json({ eventId, activeSessionCount: count });
});

/**
 * GET /api/sessions/:sessionId
 *
 * Returns detailed information about a specific watch session including:
 *   - Current state (active / paused / inactive)
 *   - Total duration and active watch time (excludes pause periods)
 *   - Count and full list of events received
 *
 * Returns 404 if the sessionId has never been seen.
 */
router.get("/sessions/:sessionId", (req: Request<{ sessionId: string }>, res: Response) => {
  const { sessionId } = req.params;
  const details = getSessionDetails(sessionId);
  if (!details) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json(details);
});

/**
 * POST /api/player/events (plural)
 *
 * Batch ingestion endpoint. Accepts an array of watch events in a single request.
 * Reduces HTTP overhead during traffic spikes — instead of 1000 individual POSTs,
 * the SDK (or a batching proxy) can send one request with 1000 events.
 *
 * Each event is validated individually. If any fail validation, the entire batch
 * is rejected (atomic — all or nothing) to avoid partial ingestion ambiguity.
 *
 * Returns 201 with the count of accepted events, or 400 with the first validation error.
 */
router.post("/player/events", (req: Request, res: Response) => {
  const body = req.body;

  if (!Array.isArray(body)) {
    res.status(400).json({ error: "Request body must be a JSON array of events" });
    return;
  }

  if (body.length === 0) {
    res.status(400).json({ error: "Events array must not be empty" });
    return;
  }

  // Validate all events before storing any (atomic batch)
  for (let i = 0; i < body.length; i++) {
    const error = validateWatchEvent(body[i]);
    if (error) {
      res.status(400).json({ error: `Event at index ${i}: ${error}` });
      return;
    }
  }

  // All valid — store them
  for (const event of body as WatchEvent[]) {
    saveEvent(event);
  }

  res.status(201).json({ message: "Events received", count: body.length });
});

/**
 * GET /api/stats
 *
 * Service-level metrics for observability. Returns counts of total events,
 * unique sessions, and unique content events being tracked.
 *
 * Useful for operations to verify the service is ingesting data and for
 * debugging ("are events actually arriving?").
 */
router.get("/stats", (_req: Request, res: Response) => {
  res.json(getStats());
});

export default router;
