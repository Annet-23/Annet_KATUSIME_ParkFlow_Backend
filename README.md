# Annet Katusime — ParkFlow Backend

Node.js and Express REST API for the ParkFlow parking system. MySQL stores users, roles, facilities, slots, vehicles, sessions, prices, payments and audit history. The included browser app in `public/` calls this API.

## Requirements

- Node.js 22 or newer
- MySQL 8.0 or newer
- MySQL Workbench (or the MySQL command line client)

## Why MySQL

MySQL is a relational database suited to this system because facilities, slots, sessions, vehicles, users and payments rely on linked records. Foreign keys and checks protect those links, while transactions and row locks keep slot allocation and checkout consistent.

## Setup

1. Create a MySQL database user with permission to create and update tables.
2. Open `database/schema.sql` in MySQL Workbench and run it. It creates the `parkflow` database and all tables, foreign keys, indexes and checks.
3. Copy `.env.example` to `.env` and enter your local database settings. Replace every `replace_` value. Keep `.env` private; it is ignored by Git.
4. Install packages and create the sample account and records:

```powershell
npm install
npm run seed
npm test
npm start
```

5. Open `http://localhost:3000`. Sign in using the `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` values in your local `.env`.

For a strong JWT secret, generate a random value locally, for example with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`, then place it in `.env`. Never commit the generated value.

The seed command creates the owner account, City Centre Parking, 12 slots, pricing rules, five active sample sessions, and one completed sample session with a simulated payment. The demo credentials are the values you chose in `.env`; no real password is included in the repository.

## Roles and access

- `OWNER`: manage users and facilities; access assigned facilities; manage operations and reports.
- `MANAGER`: create attendant or cashier users in assigned facilities; manage operations and reports.
- `ATTENDANT`: view assigned facilities, register incoming vehicles, and use session operations.
- `CASHIER`: view assigned facilities and record authorized payments.

Every protected API requires a bearer token returned by `POST /api/v1/auth/login`. Facility access is checked against `user_facilities` for each request.

## API overview

All routes use the `/api/v1` prefix. Request and response examples are in `docs/openapi.yaml` and `postman/ParkFlow.postman_collection.json`.

- `GET /health` — liveness check; `GET /ready` — database readiness.
- `POST /auth/login`, `GET /auth/me`, `POST /auth/users`.
- `GET /facilities`, `GET /facilities/:facilityId/slots`, `POST /facilities`.
- `POST /vehicles/entry` — validates facility, vehicle class and available slot; creates the vehicle/session and occupies the slot in one database transaction.
- `GET /sessions?facilityId=1&search=UAB` — searches active sessions; `GET /sessions/:id` — session details.
- `POST /sessions/:id/quote` — calculates duration and fee using the server pricing rules.
- `POST /sessions/:id/payments` — records cash or simulated mobile money; requires an `Idempotency-Key` header.
- `GET /reports/dashboard?facilityId=1`, `GET /reports/summary?facilityId=1&from=2026-12-01&to=2026-12-31`, `GET /reports/audit?facilityId=1`.

## Payment simulation

Cash payments are recorded as successful for authorized owner, manager or cashier users. Mobile money is simulated only; choose `MTN` or `AIRTEL` and send `simulationResult` as `SUCCESS`, `FAILED` or `PENDING`. No real provider credentials, mobile money API, or transaction is used. A session is completed and its slot released only when payment is `SUCCESS`. Failed and pending attempts leave the session active. The server calculates the fee and rejects a mismatched amount.

Example mobile money request:

```http
POST /api/v1/sessions/1/payments
Authorization: Bearer YOUR_TOKEN
Idempotency-Key: a-unique-request-key
Content-Type: application/json
```

```json
{
  "method": "MOBILE_MONEY",
  "provider": "MTN",
  "simulationResult": "SUCCESS",
  "amount": 4000
}
```

The amount must equal the current server quote. Use a new idempotency key for a new attempt; reuse the same key when retrying the same network request.

## Security and reliability

Passwords use bcrypt hashing. JWTs are signed from an environment secret and checked for issuer, audience and expiry. Express uses Helmet, an explicit CORS allow-list, JSON size limits, request rate limits and centralized errors. Queries use prepared statements. Vehicle entry, slot allocation and payment/session completion use transactions and row locks. Payment references and idempotency keys are unique. Audit records capture login, vehicle entry, payment and facility/user actions without storing passwords or tokens.

This is a coursework backend and sample front end. Before public production use, configure HTTPS, backups, database least-privilege accounts, persistent rate limiting, structured monitoring, secrets management, and a formal account recovery process.

## Frontend connection

`public/index.html` is the ParkFlow browser app connected to the API. Open it at `http://localhost:3000` after starting the server. After login, it retrieves assigned facilities and uses the API for dashboard numbers, slot availability, vehicle registration, session search and simulated checkout. Vehicle images are represented by an HTTP or HTTPS photo URL reference; the server does not receive image uploads.

## Git workflow

The required working branch is `day2-backend`. The `.gitignore` excludes `.env`, `node_modules`, logs and test output. Use meaningful commits and push the branch to the GitHub repository created for this assessment. The repository URL and final commit SHA should be included in the final hand-in.

