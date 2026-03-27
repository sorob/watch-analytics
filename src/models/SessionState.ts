export interface SessionState {
  sessionId: string;
  eventId: string;
  userId: string;
  startTime: number;
  lastEventTime: number;
  lastHeartbeat: number | null;
  pausedSince: number | null;
  totalPausedMs: number;
  hasEnd: boolean;
  hasBufferEnd: boolean;
  eventsReceived: number;
}