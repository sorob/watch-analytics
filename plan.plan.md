# Watch Session Tracker — AI-First Project Plan

## Overview

Build a real-time watch session tracking service for FloSports. The service ingests
player SDK events via REST API and exposes query endpoints for concurrent viewer
counts and session details. TypeScript + Node.js, ~2 hour time-boxed take-home.

---

## 1. AI-First Project Setup (Do This First — 10 min)

Before writing any code, configure the AI tooling. This is the single highest-impact
step for AI-assisted development. Structured AI development produces 1.7x fewer
defects and 2.74x fewer security vulnerabilities vs ad-hoc prompting (CodeRabbit 2025).

### 1a. Create `.cursor/rules/` directory with project-specific rules

```
.cursor/rules/
├── project.mdc          # Always-on: tech stack, architecture, commands
├── typescript.mdc       # Glob: **/*.ts — TS conventions
├── express-api.mdc      # Glob: src/routes*.ts, src/app.ts — Express patterns
├── testing.mdc          # Glob: tests/**/*.ts — Jest/Supertest conventions
├── models.mdc           # Glob: src/models/**/*.ts — data modeling rules
└── store.mdc            # Glob: src/store*.ts — in-memory store patterns
```

**Why:** Cursor reads `.mdc` rules automatically per-file, keeping the AI focused
on the right patterns for each part of the codebase. No manual @-mentions needed.

### 1b. Create `CLAUDE.md` at project root

For Claude Code users, this serves as persistent project memory loaded every session.
Covers: commands, architecture, tech stack, forbidden patterns, testing conventions.

### 1c. Initialize git repo with conventional commits

```bash
git init
git add -A
git commit -m "chore: initial project scaffold with AI rules"
```

**Commit trail matters** — the PRD says evaluators want to see how you approached
the problem. Commit after each logical phase.

---

## 2. Project Architecture Assessment

### What exists now (v0 — previous session)

```
src/
  index.ts              # Server entry point (port 3000)
  app.ts                # Express app + JSON middleware
  routes.ts             # 3 endpoints: POST event, GET active-sessions, GET session
  store.ts              # In-memory Map store with materialized session state
  models/
    WatchEvent.ts       # WatchEvent interface + EventType enum
    SessionDetails.ts   # SessionDetails interface
    SessionState.ts     # SessionState interface (materialized metadata)
tests/
  routes.test.ts        # 10 tests (6 POST validation, 4 GET session)
scripts/
  load_mock_data.py     # Python script for manual integration testing
```

### What's working well

- [x] Event ingestion with full validation (POST /api/player/event)
- [x] Active session count with 45s heartbeat timeout (GET /api/events/:eventId/active-sessions)
- [x] Session details with state derivation (GET /api/sessions/:sessionId)
- [x] Materialized session state pattern (O(1) queries)
- [x] Active watch time calculation (subtracts pause periods)
- [x] Test isolation via clearStore()
- [x] Express app separated from server for testability

### Gaps and improvements needed

- [ ] No `node_modules` or `package-lock.json` (needs `npm install`)
- [ ] Missing health check endpoint (GET /health)
- [ ] No request logging (morgan or custom)
- [ ] No graceful error handling for malformed JSON
- [ ] Active session count scans all sessions (could index by eventId)
- [ ] No duplicate event detection (eventId field on the event itself)
- [ ] Tests don't cover active-session-count endpoint
- [ ] Tests don't cover edge cases: duplicate events, out-of-order events
- [ ] `buffer_end` as session termination is debatable (README notes this)
- [ ] No `.gitignore` file
- [ ] README tools section should mention Cursor specifically

---

## 3. Implementation Plan — Phased Approach

### Phase 1: Foundation & Tooling (15 min)

**Goal:** Get the project buildable, testable, and git-tracked with AI rules in place.

| # | Task | File(s) | Priority |
|---|------|---------|----------|
| 1.1 | Create `.cursor/rules/` with all .mdc files | `.cursor/rules/*.mdc` | P0 |
| 1.2 | Create `CLAUDE.md` | `CLAUDE.md` | P0 |
| 1.3 | Create `.gitignore` | `.gitignore` | P0 |
| 1.4 | Run `npm install` and verify build/test | terminal | P0 |
| 1.5 | Initialize git, first commit | terminal | P0 |
| 1.6 | Add `.nvmrc` or `engines` field | `package.json` | P1 |
| 1.7 | Add `prettier` + `eslint` config | `package.json` | P2 |

**AI approach:** Use Cursor Agent mode to scaffold all files at once. The rules
files guide subsequent AI interactions — investing here pays compound returns.

### Phase 2: Core Service Hardening (30 min)

**Goal:** Make the existing code production-quality for a v1 prototype.

| # | Task | File(s) | Priority |
|---|------|---------|----------|
| 2.1 | Add health check endpoint (GET /health) | `src/routes.ts` | P0 |
| 2.2 | Add request logging middleware | `src/app.ts` | P1 |
| 2.3 | Add global error handler for malformed JSON | `src/app.ts` | P1 |
| 2.4 | Index sessions by eventId for O(1) active count | `src/store.ts` | P1 |
| 2.5 | Add idempotency: skip duplicate events by eventId | `src/store.ts` | P2 |
| 2.6 | Validate ISO 8601 timestamps in event ingestion | `src/routes.ts` | P2 |
| 2.7 | Add request body size limit (e.g., 10kb) | `src/app.ts` | P2 |

**AI approach:** Ask AI to implement each change one at a time. Review the diff
before accepting. Run tests after each change to catch regressions.

### Phase 3: Testing (30 min)

**Goal:** Cover the important business logic paths the evaluators care about.

| # | Task | File(s) | Priority |
|---|------|---------|----------|
| 3.1 | Test GET /events/:eventId/active-sessions endpoint | `tests/routes.test.ts` | P0 |
| 3.2 | Test session state transitions (active→paused→active) | `tests/store.test.ts` | P0 |
| 3.3 | Test heartbeat timeout makes session inactive | `tests/store.test.ts` | P0 |
| 3.4 | Test active watch time calculation with pauses | `tests/store.test.ts` | P1 |
| 3.5 | Test concurrent sessions for same event | `tests/routes.test.ts` | P1 |
| 3.6 | Test edge: event with no prior start | `tests/store.test.ts` | P2 |
| 3.7 | Test edge: duplicate event handling | `tests/store.test.ts` | P2 |

**AI approach:** Describe the test scenario in plain English, let AI generate the
test, then review assertions for correctness. The AI will write syntactically correct
tests but may miss subtle business logic — that's where your understanding matters.

**What to test and why (evaluator signal):**
- Session state machine transitions — this is the core business logic
- Heartbeat timeout behavior — the "real-time" requirement hinges on this
- Active viewer count accuracy — the primary product use case
- Input validation — shows defensive programming instincts

### Phase 4: Documentation & Polish (15 min)

**Goal:** README that demonstrates engineering judgment. The evaluators said
"this matters as much as the code."

| # | Task | File(s) | Priority |
|---|------|---------|----------|
| 4.1 | Rewrite README: assumptions, tools, trade-offs | `README.md` | P0 |
| 4.2 | Document "what I'd do next" for production | `README.md` | P0 |
| 4.3 | Add architecture decision records (brief) | `README.md` | P1 |
| 4.4 | Clean up code comments (natural, not narrating) | `src/*.ts` | P1 |
| 4.5 | Final `npm test` + `npm start` verification | terminal | P0 |

**AI approach:** Draft the README sections, but rewrite in your own voice. The
evaluators will ask you to explain decisions in the live round — make sure every
word in the README reflects your actual thinking.

### Phase 5: Stretch Goals (if time permits — 20 min)

| # | Task | Priority |
|---|------|----------|
| 5.1 | Add batch event ingestion endpoint (POST /api/player/events) | P2 |
| 5.2 | Add event replay/backfill capability | P3 |
| 5.3 | Add Swagger/OpenAPI documentation | P3 |
| 5.4 | Add Docker support (Dockerfile + docker-compose) | P3 |
| 5.5 | Add basic metrics endpoint (total events, sessions, uptime) | P3 |

**If running out of time:** Stop coding and write about these in the README
under "What I would have done." The PRD explicitly says they prefer reading
about your thinking over half-finished features.

---

## 4. Key Architectural Decisions

### ADR-1: In-Memory Store with Materialized State

**Decision:** Use a `Map<string, WatchEvent[]>` for event storage and a
`Map<string, SessionState>` for pre-computed session metadata.

**Why:** The PRD says "keep it simple" and "in-memory is fine for v1." The
materialized state pattern gives O(1) query performance without a database.

**Trade-off:** Data is lost on restart. Production would use Redis for session
state (fast reads) with a persistent store (Postgres) for event history.

### ADR-2: 45-Second Heartbeat Timeout

**Decision:** Sessions with no heartbeat in 45 seconds are considered stale.

**Why:** Heartbeats fire every 30 seconds. A 45s timeout gives a 50% grace
period for network jitter without inflating active counts.

**Trade-off:** 15-second detection latency. Product asked for 10-15 second
freshness. This is at the upper bound but acceptable for v1.

### ADR-3: Express.js (Not Fastify or Koa)

**Decision:** Use Express.js as the HTTP framework.

**Why:** Most widely understood Node.js framework. Evaluators will be familiar
with it. Minimal learning curve for whoever reads the code. Express 5 (which
this project uses) has native async support.

**Trade-off:** Slightly less performant than Fastify under load. Doesn't matter
for a v1 prototype.

### ADR-4: Event Keyed by Content EventId, Not Session

**Decision:** The event store groups events by `payload.eventId` (the content
being watched), not by `sessionId`.

**Why:** The primary query is "how many people are watching this event?" which
needs events grouped by content. Session lookup uses a separate index.

### ADR-5: Buffer Time Counts as Active Watch Time

**Decision:** Time between `buffer_start` and `buffer_end` is included in
active watch time.

**Why:** The user is still engaged and waiting for content. Subtracting buffer
time would undercount engagement. This is the standard in video analytics.

---

## 5. How to Use AI Effectively for This Project

### The Three-Phase AI Workflow

```
┌─────────────────────────────────────────────────────┐
│  PLAN (Read-Only)                                    │
│  • Explore codebase with AI                          │
│  • Ask "what's missing?" and "what could break?"     │
│  • Create implementation plan (this document)        │
│  • Time: 20% of total                               │
├─────────────────────────────────────────────────────┤
│  EXECUTE (Agent Mode)                                │
│  • One task at a time from the plan                  │
│  • AI implements, you review the diff                │
│  • Run tests after every change                      │
│  • Commit after each logical unit                    │
│  • Time: 60% of total                               │
├─────────────────────────────────────────────────────┤
│  VERIFY (Automated)                                  │
│  • npm test passes                                   │
│  • npm run build succeeds                            │
│  • npm start works and endpoints respond             │
│  • Manual smoke test with curl/Postman               │
│  • Time: 20% of total                               │
└─────────────────────────────────────────────────────┘
```

### AI Prompting Tips for This Codebase

1. **Reference specific files:** "Look at `src/store.ts` and add an eventId index"
2. **Describe the why, not just the what:** "We need O(1) active session count
   because the product dashboard polls this every few seconds"
3. **Ask for plans first:** "Before implementing, outline the changes you'd make
   to add duplicate event detection"
4. **Test-first when possible:** "Write a failing test for heartbeat timeout,
   then implement the fix"
5. **Own the output:** If AI generates code you don't understand, ask it to
   explain. You'll be asked about it in the live round.

### Common AI Mistakes to Watch For

- **Over-engineering:** AI loves adding abstractions. Push back on unnecessary
  patterns. This is a v1 prototype, not enterprise software.
- **Incorrect test assertions:** AI writes plausible but wrong assertions.
  Verify each assertion against the actual business logic.
- **Ignoring the PRD constraints:** AI may suggest adding a database, message
  queue, or Docker. The PRD says keep it simple.
- **Generic code comments:** AI tends to add "// handle the error" style
  comments. Remove these — write comments only for non-obvious decisions.
- **Missing edge cases:** AI handles the happy path well but may miss:
  events arriving out of order, sessions with no start event, duplicate
  heartbeats, clock skew between eventTimestamp and receivedAt.

---

## 6. Cursor Rules & CLAUDE.md Setup

### Files to Create

The following configuration files should be created to guide AI assistants
throughout the development process. See Section 7 for the actual content.

| File | Purpose | Scope |
|------|---------|-------|
| `.cursor/rules/project.mdc` | Tech stack, commands, architecture | Always apply |
| `.cursor/rules/typescript.mdc` | TS conventions for this project | `**/*.ts` |
| `.cursor/rules/express-api.mdc` | Express route/middleware patterns | `src/routes*.ts`, `src/app.ts` |
| `.cursor/rules/testing.mdc` | Jest/Supertest testing conventions | `tests/**/*.ts` |
| `.cursor/rules/store.mdc` | In-memory store patterns | `src/store*.ts` |
| `CLAUDE.md` | Full project context for Claude Code | Project root |

### Rule Design Principles

1. **Keep rules under 500 lines** — oversized rules cause AI to "agree and ignore"
2. **Use glob patterns** for file-specific rules instead of always-apply
3. **Emphasis keywords matter:** IMPORTANT, NEVER, ALWAYS, CRITICAL
4. **Reference files, don't copy content** — rules should point to source of truth
5. **Check rules into git** — team-wide alignment on AI behavior
6. **Test your rules** — after creating, open a relevant file and verify the AI
   follows the conventions in its suggestions

---

## 7. Definition of Done

Before submitting, verify every item:

- [ ] `npm install` succeeds without errors
- [ ] `npm test` passes all tests
- [ ] `npm start` starts the server on port 3000
- [ ] POST /api/player/event accepts valid events (201)
- [ ] POST /api/player/event rejects invalid events (400)
- [ ] GET /api/events/:eventId/active-sessions returns correct count
- [ ] GET /api/sessions/:sessionId returns session details with state
- [ ] GET /api/sessions/:sessionId returns 404 for unknown sessions
- [ ] README covers: assumptions, tools, trade-offs
- [ ] Git history shows incremental commits
- [ ] Code is clean — no TODO comments, no dead code, no console.logs
- [ ] GitHub repo is public

---

## 8. Time Budget (2 Hours)

| Phase | Time | Cumulative |
|-------|------|-----------|
| AI rules + project setup | 15 min | 0:15 |
| Core service hardening | 30 min | 0:45 |
| Testing | 30 min | 1:15 |
| README & documentation | 15 min | 1:30 |
| Final verification + git push | 15 min | 1:45 |
| Buffer for unexpected issues | 15 min | 2:00 |

**If behind schedule at 1:30:** Stop coding. Write about remaining items in
the README. Push what you have.

---

## 9. Stakeholder Tension Navigation

The PRD intentionally creates tension between three stakeholders:

| Stakeholder | Want | Implication |
|-------------|------|-------------|
| **Product** | Real-time (10-15s) viewer counts | Frequent polling or push; heartbeat timeout tuning |
| **Operations** | Zero event loss | Need backpressure, buffering, or queue (but not for v1) |
| **Engineering** | Simplicity | Resist over-engineering; in-memory is fine |

### How to navigate this in the code:

- **Product:** The 45s heartbeat timeout + polling endpoint delivers ~15s freshness.
  Note in README that SSE/WebSocket would improve this.
- **Operations:** Synchronous in-memory store means no event loss during normal
  operation. Mention in README that production needs a message queue (Kafka/SQS)
  as a durable buffer.
- **Engineering:** Keep the codebase under 500 lines of application code. No
  unnecessary abstractions. One file per concern. If you can't explain it in
  30 seconds, it's too complex.

---

## 10. Live Interview Preparation

The next round is a live code walkthrough + extension exercise. Be ready to:

1. **Walk through store.ts:** Explain the materialized state pattern, why it's
   O(1), and how `updateSessionState` works as an event reducer.
2. **Explain the heartbeat timeout:** Why 45 seconds? What happens at the boundary?
3. **Extend the service:** Likely asks:
   - "Add a new event type" → show how EventType enum + switch in updateSessionState
   - "Add persistence" → describe Redis for session state, Postgres for events
   - "Add horizontal scaling" → describe shared Redis state, sticky sessions
   - "Add rate limiting" → express-rate-limit middleware
4. **Defend trade-offs:** Why no database? Why Express over Fastify? Why not
   use a proper state machine library?
