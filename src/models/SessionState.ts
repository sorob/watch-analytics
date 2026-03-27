/**
 * Materialized session state.
 *
 * This interface represents the pre-computed metadata for a single watch session.
 * It is updated incrementally on every incoming event (see updateSessionState in store.ts)
 * so that query endpoints can read state in O(1) without replaying event history.
 *
 * Think of this as a "running summary" — it captures everything we need to answer
 * "is this session active?", "how long has the user been watching?", and
 * "what state is the session in?" without touching the raw event log.
 */
export interface SessionState {
  /** The session this state belongs to */
  sessionId: string;
  /** The content/sporting event being watched (from payload.eventId) */
  eventId: string;
  /** The viewer */
  userId: string;
  /** Epoch ms of the first event (or the "start" event if received) */
  startTime: number;
  /** Epoch ms of the most recent event — used as the "end" for duration calculations */
  lastEventTime: number;
  /** Epoch ms of the last heartbeat — null if no heartbeat received yet */
  lastHeartbeat: number | null;
  /** Epoch ms when the current pause started — null if not paused. Used to calculate open pause duration. */
  pausedSince: number | null;
  /** Accumulated pause time (ms) from all closed pause→resume pairs */
  totalPausedMs: number;
  /** Whether an "end" event was received (terminal — session is definitively over) */
  hasEnd: boolean;
  /** Whether a "buffer_end" event was received (potentially terminal if heartbeat expires) */
  hasBufferEnd: boolean;
  /** Total number of events received for this session */
  eventsReceived: number;
}
