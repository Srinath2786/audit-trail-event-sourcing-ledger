# Audit Trail — Event-Sourced Inventory & Logistics Ledger

A MERN project built on **Event Sourcing + CQRS**. Every change to a shipping container is stored as an
immutable, hash-chained event. Current state, past state and analytics are all derived from that history.

**Stack:** React + Vite + Tailwind · Node.js + Express · MongoDB (Mongoose) · JWT + bcrypt · Recharts · Swagger · Jest + Supertest

## What it does (mapped to the Axlero PDF)

| Requirement | Where it lives |
|---|---|
| A. Append-only event store | `backend/src/models/Event.js` (update/delete blocked, unique `aggregateId+version` index), `services/eventStore.js` |
| B. Event sourcing engine | `domain/shipment.js` (`decide` = business rules, `apply`/`replay` = state), `services/commandService.js` |
| C. CQRS | `commandService.js` (writes) vs `queryService.js` (reads); separate read-model collection |
| D. Read-model projections | `services/projectionService.js`: background worker + checkpoint, rebuild, consistency check |
| E. Optimistic concurrency | `expectedVersion` on every command → `409 VERSION_CONFLICT`; unique index stops racing writers |
| F. Forensic timeline | `GET /shipments/:id/events` + `components/Timeline.jsx` |
| G. Historical reconstruction | `GET /shipments/:id/state?at=` + time-travel slider (`components/TimeTravel.jsx`) |
| H. Sensor analytics | `GET /shipments/:id/temperatures` + Recharts chart with safe-range band |
| Extra: tamper evidence | SHA-256 hash chain per shipment + `GET /shipments/:id/verify` |

Events: `CONTAINER_CREATED`, `LOADED_ON_SHIP`, `LOCATION_UPDATED`, `TEMPERATURE_RECORDED`, `TEMPERATURE_SPIKE`,
`ARRIVED_AT_PORT`, `DELIVERY_COMPLETED`, `NOTE_ADDED`.
Status flow: `CREATED → LOADED → IN_TRANSIT → AT_PORT → DELIVERED`. Invalid transitions return `422`.
A temperature outside the container's own min/max is automatically stored as `TEMPERATURE_SPIKE`.

## Architecture

```
 React dashboard ──► REST API (Express: helmet, CORS, rate limit, JWT, zod)
                          │
        ┌─────────────────┴──────────────────┐
   COMMAND side                           QUERY side
 POST /shipments[/:id/commands]         GET /shipments, /:id, /events, /state,
        │                                /history, /temperatures, /analytics
  validate → replay events                      │
  → decide (rules) → check version              ▼
  → append event (hash-chained)         shipment_read_models  ◄── projection worker
        │                                (derived, rebuildable)    (checkpoint by event seq)
        ▼                                         ▲
   events (append-only) ─────────────────────────┘
```

Collections: `users`, `events`, `shipment_read_models`, `projection_checkpoints`, `idempotency_records`, `counters`.

**How consistency works.** After appending, the command service projects that shipment immediately so reads are fresh.
The background worker (every 2 s) is the safety net and uses a global event sequence checkpoint.
Projection is idempotent (it only writes if the version advances), so duplicates are harmless.
Admins can check consistency or rebuild the whole read model from events (`/api/admin/projection/*`).
Transactions are not needed: the unique `(aggregateId, version)` index is what makes concurrent appends safe, and it works on any MongoDB.

**Event ordering and the checkpoint.** A sequence number is allocated just before an event is inserted, so seq 5 can become
visible *after* seq 6. If the checkpoint simply jumped to the highest number seen, event 5 would be skipped forever. Instead:
- The checkpoint only advances through **contiguous** sequence numbers (`domain/watermark.js`). Events beyond a gap are still projected, but the checkpoint waits at the gap.
- A gap is given up on only after `SEQ_GAP_TIMEOUT_MS` (default 15 s). In practice a gap that never fills comes from an insert that failed after its number was allocated.
- If an event shows up after its gap was skipped, a **reconciliation pass** (every `RECONCILE_INTERVAL_MS`, default 30 s) compares each shipment's event version with its read model and repairs any difference.
- A projection error holds the checkpoint back, is recorded (`lastError` in `/api/admin/projection/status`), and is retried on the next pass.

**Idempotency.** Send an `Idempotency-Key` header (8–100 chars) on create/command requests.
- The key is claimed atomically (unique index on user + key) *before* the command runs. Concurrent duplicates wait for the first request and get its exact result with `replayed: true`.
- The same key with a different request returns `422 IDEMPOTENCY_KEY_REUSED`.
- A request that fails with a known error (validation, business rule, version conflict) releases the key so a corrected request can reuse it.
- A create with a key always targets the same shipment id (derived from user + key), and the key is stored on the event with a partial unique index, so even a crash between "event written" and "response saved" cannot cause a duplicate; the abandoned claim is recovered after `IDEMPOTENCY_LOCK_TIMEOUT_MS`.

**First admin.** The user collection has a partial unique index on `isBootstrapAdmin`, so the database allows exactly one bootstrap admin
even if many people register at the same instant; the others become VIEWER. Set `ADMIN_EMAIL` to make a specific address the admin instead.

**What "append-only" and "tamper-evident" mean here (honestly).**
- The API has no update/delete routes for events, and Mongoose blocks update/delete operations on the `Event` model.
- A person with direct database access could still bypass Mongoose. The hash chain doesn't prevent that; it *detects* it: editing any event breaks its hash and every later link, and `/verify` reports where. For real prevention, also use an Atlas database user with insert-only privileges on `events`.
- Every stored field is covered by the hash: event id, sequence number, aggregate, version, type, payload, both timestamps, actor id and name, and metadata (idempotency key, correlation id).
- The chain proves internal consistency. It is not a digital signature, and someone who rewrites the whole chain consistently from the start would not be caught without anchoring the head hash elsewhere.

## Run locally

Requirements: Node 18+, and MongoDB (local or an Atlas connection string).

```bash
# 1) Backend
cd backend
cp .env.example .env          # set MONGODB_URI and a long random JWT_SECRET
npm install
npm run seed                  # optional: demo users + shipments with back-dated history
npm run dev                   # http://localhost:5000  (docs: /api/docs)

# 2) Frontend (new terminal)
cd frontend
cp .env.example .env          # leave VITE_API_URL empty in dev
npm install
npm run dev                   # http://localhost:5173
```

Demo logins after `npm run seed` (password `Passw0rd!demo`; change before any real deployment):
`admin@audittrail.dev`, `operator@audittrail.dev`, `viewer@audittrail.dev`.

**Roles.** The first account to register becomes ADMIN (or, if `ADMIN_EMAIL` is set, only that email does). Everyone else starts as VIEWER. Admins change roles on the Users page. Viewers read; operators and admins can create shipments and record events. Permissions are enforced on the server; the UI only hides buttons.

## Upgrading from the first version

The hash format changed (it now covers more fields, and events gained `recordedAt` and `metadata`). A database created by the first
version will fail `/verify`. For a demo database, drop it and run `npm run seed` again.

## Tests

```bash
cd backend && npm test
```
- `tests/domain.test.js`: replay, business rules, spike detection, hash coverage of every field, sequence watermark, idempotency helpers (no database).
- `tests/reliability.test.js`: simultaneous first registrations, an event inserted after a later sequence number (deterministic reproduction), gap timeout and reconciliation, simultaneous requests with one Idempotency-Key, crash recovery, and tampering with actor, metadata, timestamps, ids and sequence numbers.
- `tests/api.test.js`: auth and roles, full lifecycle, 400/404/409/422 responses, concurrent commands (exactly one wins), idempotent retries, append-only enforcement, time-travel reconstruction, worker recovery and rebuild, tamper detection, analytics. Uses an in-memory MongoDB (`mongodb-memory-server`, which downloads a MongoDB binary on first run).

Frontend: `cd frontend && npm run build` must succeed. The frontend has no automated tests yet.

## Deploy

1. **MongoDB Atlas.** Create a free cluster, a database user, and allow network access (0.0.0.0/0 for a demo, or Render's outbound IPs). Copy the connection string.
2. **Render (backend).** New Web Service from your GitHub repo, root directory `backend`, build `npm install`, start `npm start`, health check `/api/health`.
   Environment: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` (long random), `CORS_ORIGINS` (your Vercel URL, no trailing slash), `ADMIN_EMAIL` (your email). `render.yaml` in the repo root defines this.
3. **Vercel (frontend).** Import the repo, root directory `frontend`, framework Vite (build `npm run build`, output `dist`).
   Environment: `VITE_API_URL=https://<your-render-service>.onrender.com/api`. `vercel.json` handles SPA routing.
4. Register with the `ADMIN_EMAIL` address on the live site, then check `https://<render-url>/api/health` and `/api/docs`.
   Render's free tier sleeps when idle, so the first request can take about 30 seconds.

## API overview

Full interactive docs at `/api/docs`. All responses are `{ "data": … }` or `{ "error": { "code", "message", "details" } }`.

| Method | Path | Access |
|---|---|---|
| POST | `/api/auth/register`, `/api/auth/login` | public (rate-limited) |
| GET | `/api/auth/me` | any user |
| GET | `/api/shipments?q&status&from&to&page&limit&sort&order` | any user |
| POST | `/api/shipments` | operator, admin |
| POST | `/api/shipments/:id/commands` `{type, expectedVersion, payload}` | operator, admin |
| GET | `/api/shipments/:id`, `/events`, `/state?at=&version=`, `/history`, `/temperatures`, `/verify` | any user |
| GET | `/api/analytics/summary` | any user |
| GET/PATCH | `/api/users`, `/api/users/:id/role` | admin |
| GET/POST | `/api/admin/projection/status`, `/rebuild` | admin |

Write endpoints accept an `Idempotency-Key` header so a retried request never creates a second event.

## Configuration (backend)

| Variable | Required in production | Purpose |
|---|---|---|
| `MONGODB_URI` | yes | Atlas connection string |
| `JWT_SECRET` | yes (16+ chars) | token signing |
| `CORS_ORIGINS` | yes | comma-separated frontend origins |
| `ADMIN_EMAIL` | recommended | only this email becomes ADMIN |
| `SEQ_GAP_TIMEOUT_MS`, `RECONCILE_INTERVAL_MS`, `IDEMPOTENCY_WAIT_MS`, `IDEMPOTENCY_LOCK_TIMEOUT_MS` | no | reliability tuning, see `.env.example` |

The server refuses to start in production without `MONGODB_URI`, `CORS_ORIGINS` and a valid `JWT_SECRET`.

## Known limitations

- Password reset, email verification and refresh tokens are not implemented (access tokens last 8 h; logout clears the token client-side).
- Hash chain is per shipment (aggregate), not global. Deleting the *last* events of a chain cannot be detected by the chain alone; anchor the head hash elsewhere if you need that.
- Analytics are computed on demand with MongoDB aggregations; fine for portfolio-scale data, not for millions of events.
