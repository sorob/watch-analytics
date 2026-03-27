# Watch Session Tracker

A real-time watch session tracking API built with TypeScript and Express. Ingests player events (play, pause, buffer, heartbeat, etc.) and provides session analytics like active watch time, session state, and concurrent viewer counts.

## Project Structure

```
src/
  index.ts                 # Server entry point (port 3000)
  app.ts                   # Express app setup and middleware
  routes.ts                # API endpoints with request validation
  store.ts                 # In-memory event store and analytics functions
  models/
    WatchEvent.ts          # WatchEvent interface and EventType enum
    SessionDetails.ts      # SessionDetails interface
tests/
  routes.test.ts           # Unit tests for API endpoints
scripts/
  load_mock_data.py        # Python script to load mock data and test the API
```

## Getting Started

### Install dependencies

```bash
npm install
```

### Run the development server

```bash
npm run dev
```

The server starts on `http://localhost:3000`.

### Build and run production

```bash
npm start
```

This compiles TypeScript and starts the server in one step.

### Run tests

```bash
npm test
```

## API Endpoints

### POST /api/player/event

Ingest a watch event. Validates the request body and stores it in memory grouped by `eventId`.

**Request body:**

```json
{
  "sessionId": "abc-123",
  "userId": "user-456",
  "eventType": "heartbeat",
  "eventId": "evt-789",
  "eventTimestamp": "2026-02-10T19:32:15.123Z",
  "receivedAt": "2026-02-10T19:32:15.450Z",
  "payload": {
    "eventId": "event-2026-wrestling-finals",
    "position": 1832.5,
    "quality": "1080p"
  }
}
```

**Supported event types:** `start`, `heartbeat`, `pause`, `resume`, `seek`, `quality_change`, `buffer_start`, `buffer_end`, `end`

**Responses:**
- `201` - Event received successfully
- `400` - Validation error (missing fields, invalid eventType, malformed payload)

### GET /api/events/:eventId/active-sessions

Returns the count of currently active sessions for a given event.

A session is considered **active** if:
- No `end` event exists
- No `buffer_end` event exists
- Last `heartbeat` is within 45 seconds

**Response:**

```json
{
  "eventId": "event-2026-wrestling-finals",
  "activeSessionCount": 3
}
```

### GET /api/sessions/:sessionId

Returns details for a specific session including current state, duration, active watch time, and all events.

**Session states:**
- `active` - Actively watching
- `paused` - User paused (last pause/resume event is a pause)
- `inactive` - Session ended (has `end` event, or `buffer_end`/`pause` with expired heartbeat)

**Response:**

```json
{
  "sessionId": "sess-001",
  "eventId": "event-2026-wrestling-finals",
  "userId": "user-100",
  "currentState": "active",
  "durationMs": 180000,
  "activeWatchTimeMs": 160000,
  "eventsReceived": 7,
  "events": [...]
}
```

**Responses:**
- `200` - Session found
- `404` - Session not found

## Testing with Mock Data (Python Script)

The `scripts/load_mock_data.py` script sends realistic event sequences to the API covering various scenarios:

| Session | User | Scenario |
|---------|------|----------|
| sess-001 | user-100 | Full watch with a pause, then ends |
| sess-002 | user-200 | Watch with buffering period, then ends |
| sess-003 | user-300 | Multiple buffer periods + quality change, then ends |
| sess-004 | user-400 | Currently active (recent heartbeats, no end) |
| sess-005 | user-500 | Active but paused |
| sess-006 | user-600 | Long-running: sends heartbeats every 30s for 15 minutes |
| sess-007 | user-700 | Currently buffering (no buffer_end yet) |
| sess-008 | user-800 | Buffer ended with expired heartbeat (inactive) |

### Running the mock data script

```bash
# Terminal 1: start the server
npm run dev

# Terminal 2: run the script (requires Python 3 + requests library)
pip install requests
python scripts/load_mock_data.py
```

Session 6 sends heartbeats in real-time over 15 minutes, giving you a window to manually test the GET endpoints while data is flowing in.

## Unit Tests

Tests are written with Jest and Supertest, covering:

**POST /api/player/event (6 tests):**
- Valid event returns 201
- Empty body returns 400
- Missing required fields returns 400
- Invalid eventType returns 400
- Malformed payload returns 400
- Non-object payload returns 400

**GET /api/sessions/:sessionId (4 tests):**
- Unknown session returns 404
- Returns session details with correct state and duration
- Returns `paused` state
- Returns `inactive` state when end event exists

## Active Watch Time Calculation

Active watch time is calculated per session by:
1. Taking the total duration from `start` to `end` (or last event if no end)
2. Subtracting time spent in `pause` -> `resume` periods
3. If still paused at the end, that remaining time is also subtracted

Buffering time (`buffer_start` -> `buffer_end`) is **included** in active watch time since the user is still engaged and waiting for content to load.

`getTotalActiveWatchTime(eventId)` sums active watch time across all sessions for an event.

---

## Assumptions Made

Since the PRD was intentionally broad, the following assumptions were made during implementation:

1. **Events are keyed by `eventId` (the content being watched), not by session.** A single `eventId` (e.g., a wrestling finals broadcast) can have many sessions (viewers). This felt like the natural grouping for analytics like "how many active viewers does this event have?"

2. **Heartbeat timeout of 45 seconds defines session liveness.** Heartbeats are sent every ~30 seconds, so 45 seconds gives a reasonable grace period before considering a session stale.

3. **`buffer_end` signals session termination** (same as `end`) for the active session count. This was based on product conversation and the interpretation that a buffer completing without resumed playback indicates the user left.

4. **Materialized session state for performance.** Session metadata (current state, pause duration, heartbeat timestamps) is updated incrementally on each incoming event, making queries O(1) lookups instead of O(n) event scans. The full event history is still stored for the session details endpoint.

5. **Payload structure is fixed.** All events share the same payload shape (`eventId`, `position`, `quality`). In practice, different event types might have different payloads (e.g., `seek` might include `fromPosition`/`toPosition`).

**Questions I would have asked the product team:**
- Should `buffer_end` without a subsequent playback event count as session termination?
- Do we need to support querying by `userId` (e.g., "what is user X watching right now")?

## Tools and Resources Used

- **Claude Code (AI assistant)** - Used throughout the entire development process: creating models and interfaces, helping and optimizing the store logic (active watch time calculation, session state derivation), writing API routes validation, generating unit tests, and creating the Python mock data script, beautifying README file.
- **Express.js** - Web framework for the REST API
- **TypeScript** - Type safety and developer experience
- **Jest + Supertest** - Unit testing and HTTP assertion
- **Python + requests** - Mock data loading script for manual/integration testing
- **Node.js** - Runtime environment

## Trade-offs Made

### What I prioritized
- **Correctness of session state logic** - The state derivation (active/paused/inactive) handles edge cases like expired heartbeats combined with pause or buffer states. This was the core business logic and worth getting right.
- **Query performance** - Used a materialized session state pattern where metadata is updated on each incoming event. This makes state lookups, active session counts, and watch time calculations O(1) per session instead of scanning the full event history on every query.
- **Input validation** - The POST endpoint validates all required fields, the eventType enum, and payload structure. Bad data shouldn't corrupt the store.
- **Testability** - Extracted the Express app from the server startup so tests can import it directly. Added a `clearStore()` function for test isolation.
- **Readable code** - Added JSDoc comments and inline documentation to make the codebase self-explanatory.

### What I deliberately left out
- **Persistent storage** - Used an in-memory `Map` instead of a database. This means all data is lost on server restart. For a production system, this would be the first thing to change, but it keeps the scope manageable and the focus on business logic.
- **Authentication/authorization** - No auth on any endpoint. A production system would need API keys or JWT tokens at minimum.
- **Rate limiting** - No protection against abuse. High-frequency event ingestion could exhaust memory.
- **Pagination** - The session details endpoint returns all events in the response. For long sessions with thousands of heartbeats, this would need pagination.
- **Logging/monitoring** - No structured logging, metrics, or health check endpoints.
- **Concurrent event ordering** - Events are sorted by `eventTimestamp` at query time but there's no handling for out-of-order delivery or duplicate detection.

### Where I cut scope and why
- **No per-user endpoints** - The PRD focuses on event-level and session-level analytics. User-level queries ("what is user X watching?") could be added but weren't in scope.
- **No WebSocket/SSE for real-time updates** - The active session count endpoint is polling-based. Real-time push would be better for a dashboard but adds complexity.
- **Single-process only** - The in-memory store doesn't support horizontal scaling. Multiple server instances would each have their own isolated store. This is fine for a prototype but would need Redis or similar for production.
