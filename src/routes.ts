import { Router } from "express";
import type { Request, Response } from "express";
import { EventType } from "./models/WatchEvent";
import type { WatchEvent } from "./models/WatchEvent";
import { saveEvent, getActiveSessionCount, getSessionDetails } from "./store";

const REQUIRED_FIELDS: (keyof WatchEvent)[] = [
  "sessionId",
  "userId",
  "eventType",
  "eventId",
  "eventTimestamp",
  "receivedAt",
  "payload",
];

const VALID_EVENT_TYPES = Object.values(EventType) as string[];

/**
 * Validates required fields, eventType enum, and payload shape. Returns error message or null if valid.
 * @param body 
 * @returns 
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

// Ingest a watch event and store it by eventId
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

// Returns count of currently active sessions for an event
router.get("/events/:eventId/active-sessions", (req: Request<{ eventId: string }>, res: Response) => {
  const { eventId } = req.params;
  const count = getActiveSessionCount(eventId);
  res.json({ eventId, activeSessionCount: count });
});

// Returns session details (state, duration, events)
router.get("/sessions/:sessionId", (req: Request<{ sessionId: string }>, res: Response) => {
  const { sessionId } = req.params;
  const details = getSessionDetails(sessionId);
  if (!details) {
    res.status(404).json({ error: "Session not found" });
    return;
  }
  res.json(details);
});

export default router;
