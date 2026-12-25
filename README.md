# Hera Hospitality — Reservation Management System

An internal web application for Hera Hospitality staff to record guest reservations, prevent double bookings, check guests in and out, and monitor the availability of the hotel's 12 accommodation units.

There are no payment, billing, invoicing or transaction features. The system covers reservations, guest records, room availability and hotel operations only.

| Area | Technology |
|---|---|
| Frontend (`client/`) | React 18, Vite, TypeScript, Tailwind CSS v4, React Router, TanStack Query, React Hook Form, Zod |
| Backend (`server/`) | Node.js 20+, Express 5, TypeScript, node-postgres (`pg`), bcrypt, Zod |
| Database | PostgreSQL — hosted on Supabase in production; a built-in local copy in development |

---

## 1. Quick start (local development)

**You need:** Node.js 20 or newer. Nothing else: in development the API starts its own private PostgreSQL automatically (data is kept in `server/.pgdata`, port 54329). To use Supabase or another PostgreSQL instead, set `DATABASE_URL` in `server/.env`.

### Backend

```bash
cd server
npm install
cp .env.example .env        # then edit .env: set JWT_SECRET (DATABASE_URL optional locally)
npm run dev                 # http://localhost:4000
```

When the API starts for the first time it:

1. Creates the database tables if they don't exist yet (from `server/db/schema.sql`; it never drops or changes data).
2. Creates the 12 accommodation units (only the ones that are missing; existing rooms are never overwritten).
3. Creates the two initial accounts **only if the users table is empty**. Restarting the server never recreates accounts or resets passwords.

You can also run the same step on its own with `npm run seed`.

### Frontend

In a second terminal:

```bash
cd client
npm install
npm run dev                 # http://localhost:5173
```

In development, Vite forwards `/api` requests to `http://localhost:4000`, so the frontend and API share an origin and the session cookie just works.

### First sign-in

| Role | Username | Initial password |
|---|---|---|
| Administrator | `Administrator` | `Admin` |
| Receptionist | `Receptionist` | `Password` |

Both accounts must set a new password on first sign-in. Until they do, the API refuses every request except changing the password. New passwords need at least 8 characters with letters and numbers.

> **Before entering real guest information,** sign in with both accounts and replace these initial passwords. In production, set `INITIAL_ADMIN_PASSWORD` and `INITIAL_RECEPTIONIST_PASSWORD` to private values before the first start.

---

## 2. Accommodation inventory

Seeded exactly as specified (see `server/src/seed.ts`):

| Category | Units |
|---|---|
| Deluxe Room (7) | Room 1, Room 2, Room 3, Room 5, Room 6, Room 7, Room 9 |
| Executive Room (2) | Room 4, Room 8 |
| Business Suite (2) | Apollo Suites, Athena Suites |
| Presidential Suite (1) | Zeus |

No prices, capacities or amenities are stored. Administrators can rename, reclassify or deactivate units on the **Rooms** page. Units are never deleted, and a unit with current or upcoming bookings can't be deactivated.

---

## 3. What each role can do

| Capability | Administrator | Receptionist |
|---|:-:|:-:|
| Create, view, search and edit reservations | ✓ | ✓ |
| Cancel reservations (records are kept) | ✓ | ✓ |
| Check guests in and out | ✓ | ✓ |
| Room availability calendar and date-range checker | ✓ | ✓ |
| Guest records and stay history | ✓ | ✓ |
| Edit cancelled or checked-out reservations, undo check-in or check-out, reinstate cancelled bookings | ✓ | — |
| Back-date a reservation (check-in date in the past) | ✓ | — |
| Rooms and suites management | ✓ | — |
| Staff accounts (create, deactivate, reset password) | ✓ | — |
| Reports (occupancy) | ✓ | — |
| Activity logs | ✓ | — |
| System settings | ✓ | — |

These rules are enforced by the API (`requireRole` middleware and per-transition checks in `server/src/routes/reservations.ts`). The interface also hides what a user can't use, but hiding is not what protects the data.

After signing in, administrators land on `/admin` and receptionists on `/reception`.

---

## 4. Booking rules

- **Nights** = check-out date − check-in date. Check-out must be later than check-in. The maximum stay is 365 nights.
- **Check-in is inclusive and check-out is exclusive.** A guest can check in on the same day another guest checks out of that room. An administrator can switch this off in **Settings → Allow same-day turnover**, which then requires a free day between stays.
- **Reserved** and **Checked In** reservations block a room. **Cancelled** and **Checked Out** reservations don't.
- **Status changes:**
  - Reserved → Checked In: only from the check-in date onwards.
  - Checked In → Checked Out.
  - Reserved → Cancelled.
  - Administrators can also undo a check-in or check-out, and reinstate a cancelled booking. Reinstating re-checks availability.
- Every status change records who made it and when, with an optional note. It also appears in the activity log.
- **Double-booking protection, in two layers:** (1) the API saves each booking inside a database transaction that holds a per-room lock while it checks for overlaps, so two staff members booking the same room at the same moment get a clear "not available" message rather than both succeeding; (2) the database itself has an exclusion constraint (`reservations_no_overlap`) that refuses any two Reserved / Checked In stays in the same room on the same night, even if something bypassed the API. The test suite fires 8 simultaneous bookings for one room and checks that exactly one is accepted, and separately checks that a direct database insert of an overlapping stay is refused.
- **Repeat guests:** when the name and phone number match an existing guest, the new booking is linked to that guest record. Staff can also pick an existing guest from the search box in the form. Guest details are edited on the **Guest Records** page.
- **"Today"** means today in the hotel's time zone. It defaults to `Africa/Lagos` and can be changed in **Settings**.

---

## 5. Security

- Passwords are hashed with bcrypt (12 rounds). Hashes are never returned by the API, and passwords are never displayed.
- Sessions use a signed token in an `httpOnly` cookie (`Secure` in production) and expire after 12 hours by default. Changing a password, resetting it, deactivating an account or changing a role signs out that user's existing sessions.
- After 10 failed sign-in attempts from the same IP and username, sign-in is blocked for 15 minutes. There is also a general API rate limit.
- State-changing requests must include an `X-Requested-With` header, and CORS only allows the configured origins. Together these provide CSRF protection.
- Every request is validated on the server with Zod, and Helmet sets the security headers.
- There is no public registration. Only administrators create accounts.
- The activity log records sign-ins (including failed attempts), every reservation creation, edit, cancellation and status change, and all administrative actions.

---

## 6. Testing

```bash
cd server
npm test
```

This runs an end-to-end suite against the real API and a separate database (`hera_hospitality_test`, which is dropped at the start of each run). It covers:

- the exact 12 seeded units, and seeding being idempotent;
- initial sign-in and the forced password change;
- backend role enforcement and the CSRF check;
- creating, editing (in place), searching, filtering and cancelling reservations;
- overlap rejection and same-day turnover;
- concurrent booking races;
- the status flow and dashboard figures checked against the database;
- staff management, settings and reports;
- audit logging;
- data surviving an application restart;
- the absence of any payment endpoints.

Tests start their own local PostgreSQL and use a separate `hera_test` database that is wiped on every run. To use another server set `TEST_DATABASE_URL` — never point it at your real database.

Type checks: `npm run typecheck` in `server/`, and `npm run typecheck` in `client/`.

---

## 7. Deployment (Supabase + Render + Vercel)

### 7.1 Database: Supabase

1. Create a project at <https://supabase.com/dashboard> (the free plan is enough to start). Choose a region near Abuja, e.g. **West EU (London)** or **Central EU (Frankfurt)**, and save the **database password** somewhere safe.
2. Open **Connect** (top of the project page) → **Connection string** → **Session pooler**, and copy the URI. It looks like
   `postgresql://postgres.abcdefghijkl:[YOUR-PASSWORD]@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`.
   Replace `[YOUR-PASSWORD]` with the database password. Use the *Session pooler* string, not *Direct connection*: Render connects over IPv4, which the direct address doesn't support.
3. That's all. You don't need to create tables: the API creates them on first start from `server/db/schema.sql`. (You can also paste that file into Supabase's **SQL Editor** and run it yourself; it is safe to run more than once.)

**Viewing data:** Supabase's **Table Editor** shows every table: `reservations`, `guests`, `rooms`, `users`, `audit_logs`, `settings`, `reservation_status_history`. Make changes through the Hera app rather than editing rows by hand, so they are validated and recorded in the activity log. Passwords are stored only as bcrypt hashes.

**Security:** Row Level Security is switched on for every table with no policies, so Supabase's public API keys (anon / publishable) can't read guest data. Only the Hera API, which connects with the database password, can. Don't add policies or put the database password anywhere except Render.

### 7.2 Backend: Render

1. Push this folder to a GitHub repository.
2. In Render: **New + → Blueprint** and select the repository. `render.yaml` sets up the service and generates `JWT_SECRET`.

   For a manual setup instead: create a **Web Service** with root directory `server`, build command `npm ci --include=dev && npm run build`, start command `npm start`, and health check path `/api/health`.
3. Set these environment variables:

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATABASE_URL` | Supabase *Session pooler* connection string (with your password) |
   | `JWT_SECRET` | long random string (auto-generated by the blueprint) |
   | `CORS_ORIGINS` | your Vercel URL, e.g. `https://hera-hospitality.vercel.app` |
   | `TRUST_PROXY` | `1` |
   | `COOKIE_SAMESITE` | `lax` (with the Vercel proxy below) |
   | `INITIAL_ADMIN_PASSWORD` / `INITIAL_RECEPTIONIST_PASSWORD` | private first-time passwords |

4. Deploy, then open `https://<service>.onrender.com/api/health`. It should return `{"ok":true}`.

### 7.3 Frontend: Vercel

1. Edit `client/vercel.json` and replace `YOUR-RENDER-SERVICE` with your Render service name. Vercel then forwards `/api/*` to Render, so the browser treats the API as same-origin. This keeps the session cookie first-party and avoids third-party-cookie blocking on phones and Safari.
2. In Vercel: **Add New → Project**, import the repository, set **Root Directory** to `client`, and keep the Vite defaults (build `npm run build`, output `dist`).
3. Leave `VITE_API_URL` empty.
4. Deploy, sign in as `Administrator`, and change the password straight away. Then do the same for `Receptionist`.

**If you'd rather not use the proxy:** set `VITE_API_URL=https://<service>.onrender.com` on Vercel, and on Render set `COOKIE_SAMESITE=none`. Some browsers block cross-site cookies, so the proxy is the recommended setup.

---

## 8. Maintenance

- **Backups:** Supabase's paid plans take daily backups (Database → Backups). On the free plan, export regularly (Table Editor → export CSV, or `pg_dump` with the connection string). Everything — reservations, guests, accounts and audit logs — lives in the PostgreSQL database.
- **Free-plan pausing:** Supabase pauses free projects after a week with no activity. Normal daily use of the system keeps it awake; if it is paused, restore it from the Supabase dashboard. Upgrade to a paid plan for production use.
- **Staff turnover:** deactivate accounts rather than sharing passwords. Use **Reset password** to issue a temporary password; the staff member must replace it at next sign-in.
- **Locked-out administrator:** if every administrator password is lost, open Supabase's **SQL Editor** and set a new bcrypt hash, e.g. generate one with `node -e "console.log(require('bcryptjs').hashSync('TempPass123', 12))"` in `server/`, then run `update users set password_hash = '<hash>', must_change_password = true, token_version = token_version + 1 where username = 'Administrator';`. Alternatively, have another administrator use **Reset password**. The system always keeps at least one active administrator.
- **Rotating `JWT_SECRET`** signs everyone out, which is safe to do at any time.
- **Updating:** run `npm outdated` in both folders, update, then run `npm test` and `npm run build` before deploying.
- **Logs:** Render keeps the server output. Unexpected errors are logged with an `[unhandled error]` prefix, and failed audit writes with `[audit]`.

---

## 9. Project structure

```
server/
  src/
    config.ts            environment configuration
    seed.ts              idempotent rooms + initial-accounts seed
    app.ts / index.ts    Express app and entry point
    db.ts                PostgreSQL connection pool, transactions, applies db/schema.sql
    localDb.ts           private local PostgreSQL for development and tests
    lib/domain.ts        types, constants and row → API mapping for users, rooms, guests, reservations
    routes/              auth, users, rooms, reservations, availability, dashboard, guests, audit, reports, settings
    middleware/auth.ts   session cookie, role checks, forced password change, CSRF header
    lib/                 overlap queries and room lock, audit writer, dates, errors
  db/schema.sql          tables, indexes, no-overlap constraint, row level security
  tests/integration.ts   end-to-end API tests
client/
  src/
    pages/               one file per screen
    components/          UI kit, layout, reservation form/table, calendar helpers
    auth/                session context and route guards
    lib/                 API client, types, date helpers
```

### API overview (all under `/api`, JSON)

| Method & path | Who | Purpose |
|---|---|---|
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/change-password` | all | Session |
| `GET/POST /users`, `PATCH /users/:id`, `POST /users/:id/reset-password` | admin | Staff accounts |
| `GET /rooms` · `POST /rooms`, `PATCH /rooms/:id` | all · admin | Inventory |
| `GET/POST /reservations`, `GET/PATCH /reservations/:id` | staff | Reservations (search `q`, `status`, `category`, `roomId`, `from`, `to`, `sort`, `page`) |
| `POST /reservations/:id/status`, `POST /reservations/:id/cancel` | staff | Status changes |
| `GET /availability?checkIn&checkOut`, `GET /availability/calendar?from&days` | staff | Availability |
| `GET /dashboard/summary` | staff | Dashboard figures |
| `GET /guests`, `GET/PATCH /guests/:id` | staff | Guest records and history |
| `GET /audit-logs` | admin | Activity log |
| `GET /reports/occupancy?from&to` | admin | Occupancy report |
| `GET /settings` · `PUT /settings` | all · admin | System settings |
