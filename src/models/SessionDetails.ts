import { WatchEvent } from "./WatchEvent";

export interface SessionDetails {
  sessionId: string;
  eventId: string;
  userId: string;
  currentState: "active" | "paused" | "inactive";
  durationMs: number;
  activeWatchTimeMs: number;
  eventsReceived: number;
  events: WatchEvent[];
}