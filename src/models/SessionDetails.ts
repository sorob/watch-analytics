/**
 * Session details response shape.
 *
 * Returned by GET /api/sessions/:sessionId. Combines the derived state
 * from materialized SessionState with the full raw event timeline.
 */
import { WatchEvent } from "./WatchEvent";

export interface SessionDetails {
  sessionId: string;
  /** The content/sporting event the viewer was watching */
  eventId: string;
  userId: string;
  /**
   * Derived session state:
   *   "active"   — watching, heartbeat is fresh
   *   "paused"   — user paused, heartbeat still fresh
   *   "inactive" — ended, or heartbeat expired while paused/buffered
   */
  currentState: "active" | "paused" | "inactive";
  /** Total elapsed time from first to last event (ms) */
  durationMs: number;
  /** Duration minus pause periods — how long the user was actually watching (ms) */
  activeWatchTimeMs: number;
  /** How many events were received for this session */
  eventsReceived: number;
  /** Full event timeline, sorted chronologically */
  events: WatchEvent[];
}
