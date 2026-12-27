# Emergency Ambulance Dispatch System: Backend

TypeScript · Express · Prisma · PostgreSQL · Redis · JWT (cookie + bearer) · bKash tokenised checkout · Cloudinary · Nodemailer

Implements the full requirements document: guest SOS with tracking code, automatic nearest-ambulance dispatch,
priority waiting queue, driver / hospital / dispatcher / admin workflows, bKash payment, notifications, audit log and reports.

## Quick start

```bash
cp .env.example .env            # fill DATABASE_URL, REDIS_URL, the 3 secrets, seed credentials
docker compose up -d            # PostgreSQL 16 + Redis 7
npm install
npm run prisma:generate
npm run db:setup                # prisma db push + SQL integrity guards (partial unique indexes, CHECKs)
npm run db:seed                 # admin + emergency types (+ demo fleet if SEED_DEMO_PASSWORD is set)
npm run dev                     # http://localhost:5000/api/v1   (health: /health, /ready)
```

DATABASE_URL for the compose file: `postgresql://ambulance:ambulance_dev_password@localhost:5432/ambulance_db`.
Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.

**Using migrations instead of `db push`:** `npm run db:migrate -- --name init`, then `npm run db:indexes`
(`prisma/sql/partial_indexes.sql` is idempotent; add it to the migration if you prefer). In CI/production: `npm run db:deploy && npm run db:indexes`.

Production: `npm run build && npm start`. All SMTP / Cloudinary / bKash variables become mandatory (the app refuses to boot otherwise).
Set `TRUST_PROXY` to the number of proxies in front of the app, and `COOKIE_SAMESITE=none` only for a cross-site HTTPS frontend.

### Demo accounts (when `SEED_DEMO_PASSWORD` is set)
`dispatcher@demo.local`, `driver1@demo.local` (ALS), `driver2@demo.local` (BLS), `hospital@demo.local`, plus the admin from `SEED_ADMIN_*`.

## Scripts
| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | run, compile, run compiled |
| `npm run typecheck` | strict type-check of src, seed and scripts |
| `npm test` | unit tests (state machine, priority, haversine, tracking codes, type matching) |
| `npm run test:concurrency` | many parallel assigns of one ambulance; exactly one may win (needs a running API + demo data) |

## Architecture
```
src/app/
  config/        Zod-validated env (boot fails fast, secrets >= 32 chars)
  lib/           prisma, redis, cloudinary, mailer, bkash clients
  middleware/    auth (RBAC + live DB check), validateRequest, rate limiters, upload (magic-byte check), originGuard, error handler
  utils/         ApiError, catchAsync, sendResponse, JWT, haversine, statusMachine, cache, audit, pagination
  module/        auth user emergency dispatch ambulance driver hospital station payment notification admin
                 each: route -> validation (Zod) -> controller -> service (all DB logic)
  jobs/          dispatch timeout + queue sweep + payment reconciliation (Redis-locked, safe on many instances)
prisma/schema/   one .prisma file per model group;  prisma/sql/ DB-level guards;  prisma/seed.ts
```

### Correctness under concurrency
* **Every status change goes through `transitionStatus()`**: validates the state machine, applies a conditional `UPDATE … WHERE status = :from`, and appends `status_history` in the same transaction.
* **Assignment** claims the ambulance (`WHERE status='AVAILABLE'`) and the request with conditional updates inside one short transaction. Losers get 409 and auto-dispatch falls through to the next candidate.
* **Last line of defence in PostgreSQL:** partial unique indexes allow one live dispatch per ambulance and per request, and one `PAID` payment per request; CHECK constraints stop negative bed counts.
* **Waiting queue** drains with `SELECT … ORDER BY priorityScore DESC, createdAt FOR UPDATE SKIP LOCKED`, so workers never take the same request.
* Hospital beds are reserved with `UPDATE … SET availableBeds = availableBeds - 1 WHERE availableBeds > 0`.
* Notifications, cache invalidation and e-mail run **after** commit and never fail the business operation. Network calls (bKash, Cloudinary) never run inside a DB transaction.

### Performance (no N+1, no slow algorithms)
* Ambulance matching is **one SQL query**: haversine, type filter, "already rejected" exclusion, `ORDER BY distance LIMIT n`. Only the nearest rows reach Node.
* Lists use Prisma `select` with nested relations (constant number of queries per page, never a query per row), paginated with `skip/take` + one count in the same transaction. Queue ordering matches the `(status, priorityScore DESC, createdAt)` index.
* Reports aggregate inside PostgreSQL (`GROUP BY`, `FILTER`, `date_trunc`), time-bounded.
* Notifications are batched with `createMany` (one INSERT for any number of recipients).
* Cached: emergency types (1 h), open hospitals (45 s, invalidated on every capacity / diversion / selection change), stations, settings, dashboard (30 s), notification templates, bKash token. Concurrent cache misses share one loader call.
* Refresh-token revocation is O(sessions) via a per-user Redis set, not a keyspace `SCAN`.

### Security
* bcrypt hashing; password length capped at 72 (bcrypt limit); dummy compare for unknown emails (no user enumeration / timing leak).
* JWT HS256 pinned on verify; access token in an httpOnly cookie **or** `Authorization: Bearer`; refresh token cookie scoped to `/api/v1/auth`.
* Refresh **rotation with reuse detection** (a replayed refresh token revokes every session); logout blacklists the access token's `jti`.
* Every authenticated request re-reads the user: blocked users, deleted users and changed roles are rejected immediately.
* OTP: 6 digits from a CSPRNG, stored as an HMAC, constant-time compare, single use (atomic `DEL`), attempts counted atomically **before** comparing, resend cooldown, resend does not reset the attempt counter.
* Redis-backed rate limits on global, login/register, OTP (per IP + email), emergency creation, tracking, payment and uploads.
* Zod `.strict()` bodies (mass-assignment of `role` etc. is rejected), parsed output replaces raw input, all SQL parameterised (`$queryRaw` tagged templates).
* Uploads: 2 MB cap, MIME allow-list **and** magic-byte verification, memory storage, old asset deleted after the new one is stored.
* helmet, strict CORS allow-list + `originGuard` (CSRF defence in depth), `trust proxy` configurable, 1 MB JSON limit, no stack traces in production, `x-powered-by` off.
* bKash: callback status is never trusted; the app executes/queries the payment server-side and checks amount + invoice number before marking `PAID`; replays are idempotent and Redis-locked.
* Tracking codes: ~49 bits from `crypto.randomInt`, no look-alike characters; tracking endpoints are rate limited; driver contact disappears once the trip is finished.
* Append-only `status_history`; `audit_logs` written in the same transaction as the change they describe.

## API overview (`/api/v1`)
| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register · verify-otp · resend-otp · login · refresh-token · logout`, `GET /auth/me` |
| Users | `PATCH /users/me`, `POST /users/me/avatar`, `PUT /users/me/medical`, `PATCH /users/me/password` |
| Emergencies (public) | `GET /emergencies/types`, `POST /emergencies` (+ `Idempotency-Key`), `GET /emergencies/track/:code`, `PATCH /emergencies/track/:code/cancel` |
| Emergencies (staff) | `GET /emergencies`, `GET /emergencies/:id`, `PATCH /emergencies/:id/priority`, `PATCH /emergencies/:id/cancel` |
| Patient | `GET /emergencies/my`, `POST /emergencies/:id/feedback`, `GET /payments/:requestId` |
| Dispatch | `GET /dispatch/:requestId/candidates`, `POST …/assign · auto · reassign`; driver: `GET /dispatch/my/current · my/history`, `POST /dispatch/:id/accept · reject`, `PATCH /dispatch/:id/status · hospital` |
| Fleet | `/ambulances` CRUD (+ `/documents`, driver `PATCH /ambulances/me/availability · me/location`), `/drivers` CRUD (+ `assign-ambulance`, `license`), `/stations` CRUD |
| Hospitals | `GET /hospitals/open[?requestId]`, `/hospitals/me` (+ `capacity`, `diversion`, `incoming`, `arrivals`), `PATCH /hospitals/arrivals/:dispatchId/confirm`, admin CRUD |
| Payments | `POST /payments/bkash/create`, `GET /payments/bkash/callback` |
| Notifications | `GET /notifications`, `PATCH /notifications/:id/read`, `PATCH /notifications/read-all` |
| Admin | `/admin/dashboard · users · emergency-types · settings · notification-templates · audit-logs · payments · reports/{response-times,trips,ambulance-utilization,hospital-load,cancellations}` |

Responses: `{ success, message, data, meta? }`; errors: `{ success:false, message, errors[] }`.

## Decisions beyond the spec text
* Dispatch status `CANCELLED` was added (dispatcher release / request cancelled). `EN_ROUTE → REQUESTED` is allowed so a dispatcher can reassign after a driver becomes unavailable.
* Dispatcher routes also accept `ADMIN`.
* A hospital bed is reserved when the destination is selected (released on reassign / cancel), so two ambulances cannot overbook the last bed.
* Ambulance position = last known location, refreshed automatically at each status change (incident site, hospital), otherwise the base station.
* No requirement on the emergency type => BLS or ALS ambulances only; NEONATAL units serve neonatal needs only.
* Runtime-tunable settings (admin): dispatch timeout, auto-assign on/off and max radius, base fare and per-km rate. A timed-out driver's ambulance returns to AVAILABLE as specified; if you prefer to set it OFFLINE, change one line in `rejectDispatch`.
* Fare = `baseFare + ceil(km) × perKmRate` in whole BDT (integers, no float money).

## Testing performed
Against real PostgreSQL 16 + Redis (and a local fake bKash gateway), ~110 scripted checks passed, covering: SOS → auto-dispatch → accept → trip → hospital → completion, idempotency, 2-minute duplicate guard, illegal transitions (409), parallel assignment (20 requests → exactly 1 winner), reject / timeout / re-match, priority-ordered queue drain, cancel / reassign, OTP (brute force, reuse, cooldown), refresh rotation + theft detection, logout revocation, RBAC (401/403), blocked users and role changes taking effect immediately, upload spoofing, rate limits (429), bKash success / replay / double-pay, all report endpoints.
Not exercised: real Cloudinary, SMTP and the bKash sandbox (no credentials). Run `npm run test:concurrency` and a bKash sandbox payment in your environment.
