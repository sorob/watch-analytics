# Watch Session Tracker — Claude Code Project Context

## Commands

- `npm run dev` — start dev server with ts-node (port 3000)
- `npm start` — build + run production
- `npm test` — run Jest tests
- `npm run build` — compile TypeScript

## Tech Stack

- TypeScript 6 (strict mode)
- Express 5
- Jest 30 + Supertest 7
- Node.js LTS
- In-memory storage (Maps)

## Architecture

Single-process REST API with in-memory state. No database.

```
src/index.ts     → server entry point (port 3000)
src/app.ts       → Express app, middleware, route mounting
src/routes.ts    → 3 endpoints with validation
src/store.ts     → event store + materialized session state (the core logic)
src/models/      → TypeScript interfaces and enums
tests/           → Jest + Supertest endpoint tests
```

## Key Files

- `src/store.ts` — most complex file. Contains the materialized state pattern
  where each incoming event updates a SessionState object incrementally.
  Active session count and watch time queries are O(1) per session.
- `src/routes.ts` — validation logic and endpoint definitions.
- `src/models/WatchEvent.ts` — EventType enum defines all valid event types.

## Rules

IMPORTANT: This is a v1 prototype for a take-home assessment. Keep it simple.

- NEVER add external databases, Redis, or message queues
- NEVER add unnecessary abstractions or design patterns
- ALWAYS run `npm test` after making changes
- ALWAYS use TypeScript strict mode — no `any` types
- NEVER add comments that just narrate the code
- Prefer functional style over classes
- Keep the total codebase under 500 lines of application code
- Use early returns for guard clauses in validation

## Testing

- Framework: Jest + ts-jest + Supertest
- Pattern: call `clearStore()` in beforeEach for isolation
- Import `app` from src/app (not index.ts) — avoids starting the server
- Focus tests on: validation, state transitions, active count, watch time

## Domain Context

This service tracks live video streaming sessions. A video player SDK sends
events (start, heartbeat, pause, resume, seek, quality_change, buffer_start,
buffer_end, end) as viewers watch sporting events. The service answers:
1. "How many people are watching event X right now?"
2. "What does session Y look like?" (state, duration, events)

Heartbeats fire every 30 seconds. Sessions with no heartbeat in 45 seconds
are considered stale/inactive.
