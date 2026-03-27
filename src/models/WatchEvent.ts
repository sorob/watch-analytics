export interface WatchEventPayload {
  eventId: string;
  position: number;
  quality: string;
}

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

export interface WatchEvent {
  sessionId: string;
  userId: string;
  eventType: EventType;
  eventId: string;
  eventTimestamp: string;
  receivedAt: string;
  payload: WatchEventPayload;
}
