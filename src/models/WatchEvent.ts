/**
 * Watch event types and interfaces.
 *
 * These types mirror the JSON shape emitted by the player SDK.
 * The SDK sends one of these event types every time the player
 * state changes or on a 30-second heartbeat interval.
 */

/** The nested payload inside every watch event */
export interface WatchEventPayload {
  /** The content/sporting event being watched (e.g., "event-2026-wrestling-finals") */
  eventId: string;
  /** Current playback position in seconds */
  position: number;
  /** Current video quality level (e.g., "1080p", "720p", "auto") */
  quality: string;
}

/**
 * All event types the player SDK can emit.
 *
 * Lifecycle: start → (heartbeat | pause | resume | seek | quality_change | buffer_start | buffer_end)* → end
 *
 * State-affecting events (modify session state in the store):
 *   start, heartbeat, pause, resume, buffer_end, end
 *
 * Pass-through events (stored but don't change session state):
 *   seek, quality_change, buffer_start
 */
export enum EventType {
  START = "start",
  HEARTBEAT = "heartbeat",
  PAUSE = "pause",
  RESUME = "resume",
  SEEK = "seek",
  QUALITY_CHANGE = "quality_change",
  BUFFER_START = "buffer_start",
  BUFFER_END = "buffer_end",
  END = "end",
}

/**
 * A single watch event as received from the player SDK.
 *
 * Important naming note: the top-level `eventId` identifies the content/sporting
 * event being watched (e.g., "event-2026-wrestling-finals"). It is the same as
 * `payload.eventId`. The store groups events by this field.
 *
 * In a production system, we'd likely add a separate unique `watchEventId` field
 * for deduplication, and reserve `eventId` for the content being watched.
 */
export interface WatchEvent {
  /** Unique identifier for the viewer's watch session */
  sessionId: string;
  /** The authenticated user watching */
  userId: string;
  /** What happened (start, heartbeat, pause, etc.) */
  eventType: EventType;
  /** The content/sporting event being watched — used as the grouping key in the store */
  eventId: string;
  /** When the event occurred on the client (ISO 8601) */
  eventTimestamp: string;
  /** When our server received the event (ISO 8601) — useful for detecting clock skew */
  receivedAt: string;
  /** Event-specific data: what content, where in playback, at what quality */
  payload: WatchEventPayload;
}
