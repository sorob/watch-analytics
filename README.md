# Watch Session Tracker

A real-time watch session tracking service built for the FloSports backend engineering take-home. Ingests player SDK events via REST API, tracks active watch sessions, and exposes query endpoints for concurrent viewer counts and session analytics.

## Quick Start

```bash
# Prerequisites: Node.js >= 20 (nvm use if .nvmrc is present)
nvm use            # optional — sets Node 22

# Install dependencies
npm install --legacy-peer-deps

# Start the development server (port 3000)
npm run dev

# Run tests (47 tests)
npm test

# Build and run production
npm start
```

## API Endpoints

### `POST /api/player/event` — Ingest a watch event

Accepts a single event from the player SDK, validates it, and stores it in memory. The materialized session state is updated synchronously, so the event is immediately reflected in query endpoints.

```bash
curl -X POST http://localhost:3000/api/player/event \
  -H "Content-Type: application/json" \
  -d '{
    "sessionId": "abc-123",
    "userId": "user-456",
    "eventType": "heartbeat",
    "eventId": "event-2026-wrestling-finals",
    "eventTimestamp": "2026-02-10T19:32:15.123Z",
    "receivedAt": "2026-02-10T19:32:15.450Z",
    "payload": {
      "eventId": "event-2026-wrestling-finals",
      "position": 1832.5,
      "quality": "1080p"
    }
  }'
```

**Supported event types:** `start`, `heartbeat`, `pause`, `resume`, `seek`, `quality_change`, `buffer_start`, `buffer_end`, `end`

**Responses:** `201` on success, `400` on validation error

### `GET /api/events/:eventId/active-sessions` — Concurrent viewer count

Returns the number of currently active sessions for a sporting event. This is the primary endpoint for the Product team's "concurrent viewers" dashboard.

```bash
curl http://localhost:3000/api/events/event-2026-wrestling-finals/active-sessions
# → { "eventId": "event-2026-wrestling-finals", "activeSessionCount": 3 }
```

A session is **active** if: no `end` event, no terminal `buffer_end`, and last heartbeat within 45 seconds.

### `GET /api/sessions/:sessionId` — Session details

Returns full details for a specific watch session including current state, duration, active watch time, and all events received.

```bash
curl http://localhost:3000/api/sessions/abc-123
# → { "sessionId": "abc-123", "currentState": "active", "durationMs": 180000, ... }
```

**Session states:** `active` (watching), `paused` (user paused), `inactive` (ended or timed out)

### `POST /api/player/events` — Batch ingest (plural)

Accepts an array of watch events in a single request. Reduces HTTP overhead during traffic spikes. Validation is atomic — if any event in the batch is invalid, the entire batch is rejected.

```bash
curl -X POST http://localhost:3000/api/player/events \
  -H "Content-Type: application/json" \
  -d '[
    { "sessionId": "s1", "userId": "u1", "eventType": "start", "eventId": "evt-1", "eventTimestamp": "2026-02-10T19:32:15.000Z", "receivedAt": "2026-02-10T19:32:15.300Z", "payload": { "eventId": "evt-1", "position": 0, "quality": "1080p" } },
    { "sessionId": "s1", "userId": "u1", "eventType": "heartbeat", "eventId": "evt-1", "eventTimestamp": "2026-02-10T19:32:45.000Z", "receivedAt": "2026-02-10T19:32:45.300Z", "payload": { "eventId": "evt-1", "position": 30, "quality": "1080p" } }
  ]'
# → { "message": "Events received", "count": 2 }
```

### `GET /api/stats` — Service metrics

Returns a snapshot of what the service is tracking — total events, sessions, and content events. Useful for operations to verify data is flowing.

```bash
curl http://localhost:3000/api/stats
# → { "totalEvents": 1523, "totalSessions": 42, "totalContentEvents": 3, "uptime": 3600 }
```

### `GET /health` — Health check

Returns service status and uptime. Used by load balancers and uptime monitors.

```bash
curl http://localhost:3000/health
# → { "status": "ok", "uptime": 42.5 }
```

## Project Structure

```
src/
  index.ts              # Server entry point — only starts listening
  app.ts                # Express app setup, middleware, error handling
  routes.ts             # API endpoints with request validation
  store.ts              # In-memory event store + materialized session state engine
  models/
    WatchEvent.ts       # WatchEvent interface, EventType enum
    SessionDetails.ts   # Session details response shape
    SessionState.ts     # Materialized session state interface
tests/
  routes.test.ts        # API endpoint tests (25 tests)
  store.test.ts         # Store and business logic tests (22 tests)
scripts/
  load_mock_data.py     # Python script for manual integration testing
.cursor/rules/          # AI assistant configuration (see "Tools" section)
  project.mdc           # Global: tech stack, architecture, constraints
  typescript.mdc        # TypeScript conventions (activates on *.ts files)
  express-api.mdc       # Express patterns (activates on routes/app files)
  testing.mdc           # Jest/Supertest conventions (activates on test files)
  store.mdc             # Store patterns (activates on store files)
CLAUDE.md               # Claude Code project context (persistent memory)
```

## Architecture: Materialized Session State

The core design decision is the **materialized state pattern**. Instead of replaying event history on every query, each incoming event incrementally updates a pre-computed `SessionState` object — like an event reducer in a state machine.

This gives us **O(1) per-session queries** for:
- Is this session active?
- What state is the session in?
- How long has the user been watching?
- How many people are watching this event?

The three data structures:
- `eventStore` — `Map<eventId, WatchEvent[]>`: raw events grouped by content
- `sessionStateStore` — `Map<sessionId, SessionState>`: precomputed session metadata
- `eventSessionIndex` — `Map<eventId, Set<sessionId>>`: reverse index so active-session-count doesn't scan all sessions

This approach means writes are slightly more expensive (update state on every event) but reads are fast, which matches the access pattern: events arrive at high volume, but the dashboard polls infrequently.

## Testing Strategy

47 tests across two files, organized by what they protect:

**Route tests (25):** HTTP-layer validation and endpoint behavior. "Does the API reject bad data? Do the query endpoints return correct results? Does batch ingestion work atomically?" This is the first line of defense against corrupted state.

**Store tests (22):** Business logic correctness. "Does the state machine transition correctly? Is the active count accurate? Is watch time calculated right?" These test the core value of the service.

Tests use `jest.spyOn(Date, "now")` to pin time for heartbeat-timeout-dependent assertions, avoiding flaky tests that depend on wall clock timing.

### What I chose to test and why

- **Session state transitions** — this IS the business logic. If start→pause→resume→end doesn't work correctly, nothing works.
- **Active session count** — the primary product use case. Tested with concurrent sessions, ended sessions, and expired heartbeats.
- **Active watch time** — tested with pauses, multiple pause/resume cycles, buffer periods, and unclosed pauses. Buffer time is deliberately counted as active (user is still engaged).
- **Edge cases** — duplicate pause events (shouldn't double-count), orphan resumes (shouldn't crash or produce negative time), nonexistent sessions (should return null/0, not throw).
- **Input validation** — all 9 event types accepted, malformed bodies rejected with descriptive errors.

### What I didn't test

- Express middleware wiring (integration test territory, not unit)
- Exact error message wording (too brittle — testing shape, not prose)
- Performance under load (would need a different tool — k6, autocannon)

## Assumptions

Since the PRD was intentionally broad, I made these assumptions:

1. **The top-level `eventId` IS the content event identifier.** The PRD example shows `"eventId": "evt-789"` (looks like a UUID) with `payload.eventId: "event-2026-wrestling-finals"` (looks like a content ID). But the service needs to group events by content, and the existing mock data sends the same value for both. I used the top-level `eventId` as the content grouping key. In production, I'd add a separate `watchEventId` for per-event deduplication.

2. **45-second heartbeat timeout.** Heartbeats fire every 30s. A 50% grace period (45s) accounts for network jitter. This means a dropped viewer is reflected within 15 seconds — at the upper bound of Product's "10-15 seconds" ask but acceptable for v1.

3. **`buffer_end` + expired heartbeat = session terminated.** A completed buffer cycle with no subsequent activity likely means the user left during buffering. This is debatable — if Product disagrees, we'd adjust the liveness check.

4. **Buffer time counts as active watch time.** The user is still engaged while buffering. Deducting buffer time would undercount engagement and is non-standard in video analytics.

5. **In-memory storage is acceptable for v1.** The PRD says "keep it simple" and "if your language supports in-memory state, that's fine." Node.js is a long-running process, so Maps work. Data is lost on restart.

**Questions I would have asked:**
- Should `buffer_end` without subsequent playback count as session termination?
- Do we need per-user queries (e.g., "what is user X watching right now")?
- What's the expected viewer scale? 10K concurrent? 100K? This affects whether in-memory is viable even short-term.
- Should we support event replay from an external source, or is this a standalone ingest?

## Tools and Resources Used

### AI Assistants — Cursor IDE with Claude

AI was used heavily and deliberately throughout this project. Here's specifically what it did and how it was guided:

**Project-level AI configuration (set up before writing any code):**

I created `.cursor/rules/` with 5 rule files that Cursor reads automatically based on which file you're editing:

```
.cursor/rules/
├── project.mdc      # Always-on: tech stack, architecture, commands, constraints
├── typescript.mdc    # Activates on **/*.ts — naming conventions, type safety rules
├── express-api.mdc   # Activates on src/routes*.ts, src/app.ts — Express patterns
├── testing.mdc       # Activates on tests/**/*.ts — Jest/Supertest conventions
└── store.mdc         # Activates on src/store*.ts — materialized state pattern docs
```

These rules ensure the AI knows the project context, architecture decisions, and coding standards *without me repeating them in every prompt*. For example, `store.mdc` documents the materialized state pattern and liveness rules, so when I ask the AI to add a feature to the store, it already understands the data model.

I also created `CLAUDE.md` at the project root — this serves the same purpose for Claude Code (the CLI tool). It contains commands, tech stack, architecture overview, key files, rules (what's forbidden), and domain context.

**What AI was used for:**
- **Scaffolding** — initial project structure, Express app setup, TypeScript config
- **Data modeling** — WatchEvent, SessionState, SessionDetails interfaces
- **Core business logic** — the materialized state engine in `store.ts` (I described the state machine transitions, AI implemented the reducer pattern)
- **Request validation** — the `validateWatchEvent` function and its layered checks
- **Test generation** — I described test scenarios in English ("test that duplicate pauses don't double-count pause time"), AI generated the test code, I reviewed assertions for correctness
- **Inline documentation** — AI drafted JSDoc comments, I edited them to reflect my actual understanding
- **README** — AI drafted sections, I rewrote them in my own voice

**Where I course-corrected the AI:**
- AI initially used `.js` extensions on TypeScript imports — broke ts-jest. I reverted to extensionless imports.
- AI suggested adding a database for "production readiness." I pushed back per the PRD's "keep it simple" guidance.
- AI generated a `WatchEvent.ts` comment claiming the top-level `eventId` was a unique per-event UUID. The actual implementation uses it as the content event grouping key. I caught and fixed this.
- AI's initial test fixtures had mismatched IDs between the top-level `eventId` and `payload.eventId`, causing 10 test failures. I diagnosed the root cause and fixed the test helper.

**Why this approach:**
Research (CodeRabbit 2025, 470 PRs analyzed) shows structured AI development with persistent rules produces 1.7x fewer defects and 2.74x fewer security vulnerabilities vs ad-hoc prompting. The 10-minute investment in rule files pays compound returns across every subsequent AI interaction.

### Libraries & Frameworks

- **Express 5** — HTTP framework. Chose Express for familiarity and evaluator readability. Express 5 has native async/promise support.
- **TypeScript 6 (strict mode)** — Type safety. Strict mode catches null/undefined issues at compile time.
- **Jest 30 + Supertest 7** — Testing. Supertest lets us test HTTP endpoints without starting a real server.
- **ts-node** — Development: run TypeScript directly without a build step.
- **Python + requests** — Mock data script for manual integration testing.

## Trade-offs

### What I prioritized

- **Correctness of the state machine** — The session state derivation handles edge cases: expired heartbeats combined with pause/buffer states, duplicate events, orphan resumes. This is the core business logic.
- **Query performance** — The materialized state + reverse index means both query endpoints are fast regardless of session count.
- **Testability** — Express app separated from server startup (so Supertest works), `clearStore()` for test isolation, `Date.now()` mocking for time-dependent tests.
- **Readability** — Thorough inline documentation explaining *why*, not just *what*. Every file has a header comment explaining its role in the architecture.

### What I deliberately left out

- **Persistent storage** — All data lives in memory and is lost on restart. For production: Redis for session state (fast reads), Postgres for event history (durable, queryable), and a write-ahead log or message queue as a buffer.
- **Authentication** — No auth on any endpoint. Production needs API keys or JWTs.
- **Rate limiting** — No protection against abuse. Would add `express-rate-limit` in production, with stricter limits on the ingestion endpoint.
- **Pagination** — Session details returns all events. Long sessions with thousands of heartbeats would need cursor-based pagination.
- **Logging** — No structured logging. Production needs pino or winston with request correlation IDs.
- **Duplicate detection** — No idempotency check. If the SDK retries a failed request, the event is stored twice. Would add a dedup check using a unique event ID.

### What I'd do next for production

1. **Message queue buffer** — Put Kafka or SQS between the API and the store. This decouples ingestion from processing and gives us backpressure during traffic spikes (the Operations concern about losing events).
2. **Redis for session state** — Move the materialized state to Redis. This enables horizontal scaling (multiple API instances sharing state) and survives process restarts.
3. **Postgres for event history** — Durable storage for the raw events. Enables historical analytics, replay, and audit trails.
4. **Server-Sent Events for the dashboard** — Replace polling with SSE so the concurrent viewer count updates in real-time without repeated HTTP requests.
5. **Horizontal scaling** — With Redis-backed state, we can run multiple API instances behind a load balancer. No sticky sessions needed since state is shared.

## Mock Data Script

The `scripts/load_mock_data.py` script sends realistic event sequences covering various scenarios:

| Session | User | Scenario |
|---------|------|----------|
| sess-001 | user-100 | Full watch with a pause, then ends |
| sess-002 | user-200 | Watch with buffering period, then ends |
| sess-003 | user-300 | Multiple buffers + quality change, then ends |
| sess-004 | user-400 | Currently active (recent heartbeats) |
| sess-005 | user-500 | Active but paused |
| sess-006 | user-600 | Long-running: 15 minutes of real-time heartbeats |
| sess-007 | user-700 | Currently buffering |
| sess-008 | user-800 | Buffer ended with expired heartbeat (inactive) |

```bash
# Terminal 1: start the server
npm run dev

# Terminal 2: run the mock data script
pip install requests
python scripts/load_mock_data.py
```
