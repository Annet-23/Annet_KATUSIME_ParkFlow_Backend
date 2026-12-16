# Annet Katusime — ParkFlow Backend

ParkFlow is a Node.js and Express REST API with MongoDB storage. It manages users, facilities, slots, vehicles, parking sessions, pricing, payments and audit history. The `public/` folder contains the connected ParkFlow browser app.

## Requirements

- Node.js 22 or newer
- MongoDB Community Server 8 or newer, running on this computer
- Visual Studio Code

## Run it on Windows

1. Open this folder in Visual Studio Code.
2. In the terminal, copy the settings file:

```powershell
Copy-Item .env.example .env
```

3. Open `.env`. Keep `MONGODB_URI=mongodb://127.0.0.1:27017/parkflow`. Set `JWT_SECRET` to a private random value at least 32 characters long. Set `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` to your own sign-in details. The seed password must be at least 12 characters.
4. Run these commands:

```powershell
npm install
npm run db:check
npm run seed
npm test
npm start
```

5. Open [http://localhost:3000](http://localhost:3000) and sign in with the seed email and password from `.env`.

The first seed makes an owner account, City Centre Parking, 12 slots, vehicle pricing, and five sample active sessions. MongoDB creates its database and collections when the first records are saved. The database persists in MongoDB's local data folder after the server stops.

## MongoDB data design

The database is named `parkflow`. Mongoose models define Users, Facilities, ParkingSlots, Vehicles, PricingRules, ParkingSessions, Payments and AuditLogs. MongoDB validates document types and required fields. Unique indexes protect email, facility slot numbers, tickets, payment references and idempotency keys. A partial unique index allows only one active session for each slot and each vehicle. Slot availability is calculated from its maintenance state and active session, so a slot cannot be allocated twice by simultaneous requests. Facility access is stored on each user and checked for protected operations.

## Roles

- `OWNER`: manage facilities, users, slots, pricing and operations.
- `MANAGER`: manage staff, slots, pricing and operations at assigned facilities.
- `ATTENDANT`: register vehicles and manage parking sessions at assigned facilities.
- `CASHIER`: record authorized cash and simulated mobile-money payments.

Protected API requests use the bearer token returned by `POST /api/v1/auth/login`.

## API overview

All API endpoints use `/api/v1`.

- `GET /api/v1/health` and `GET /api/v1/ready`
- `POST /api/v1/auth/login`, `GET /api/v1/auth/me`, `POST /api/v1/auth/users`
- `GET /api/v1/facilities`, `GET /api/v1/facilities/:facilityId/slots`, `POST /api/v1/facilities`
- `POST /api/v1/vehicles/entry`
- `GET /api/v1/sessions?facilityId=<id>&search=UAB`
- `GET /api/v1/sessions/:id` and `POST /api/v1/sessions/:id/quote`
- `POST /api/v1/sessions/:id/payments`
- `GET /api/v1/reports/dashboard?facilityId=<id>`
- `GET /api/v1/reports/summary?facilityId=<id>&from=2026-12-01&to=2026-12-31`
- `GET /api/v1/reports/audit?facilityId=<id>`

Request examples and responses are in `docs/openapi.yaml` and `postman/ParkFlow.postman_collection.json`.

## Simulated payments

Cash is recorded only for an authorized owner, manager or cashier. Mobile Money supports simulated MTN and Airtel outcomes (`SUCCESS`, `FAILED` or `PENDING`) and never contacts a real payment service. The server calculates the fee and rejects an amount that does not match. Each payment request needs a unique `Idempotency-Key`. The parking session closes and its slot becomes available after a successful payment.

## Security and operations

Passwords are hashed with bcrypt. JWT secrets and database connection settings stay in `.env`, which Git ignores. The API uses Helmet, CORS allow-listing, rate limits, input validation, MongoDB model validation, unique indexes, and centralized error responses. Audit records include important user and parking actions. Photo capture is stored as a web URL reference; the API does not upload image files.

For production deployment, use HTTPS, database backups, least-privilege database credentials, persistent rate limiting, monitoring and a managed secrets store. For multi-document transactions, configure MongoDB as a replica set; the local single-server setup uses MongoDB's atomic document updates and unique indexes for allocation safeguards.

## GitHub submission

Use the `day2-backend` branch. Repository: [Annet-23/Annet_KATUSIME_ParkFlow_Backend](https://github.com/Annet-23/Annet_KATUSIME_ParkFlow_Backend). Record the final commit SHA after the last push.

## Optional online deployment

The included `render.yaml` prepares the app as a Render web service. Create a MongoDB Atlas cluster and database user, then allow network connections from the Render service. In Render, create a Blueprint from this GitHub repository and select the `day2-backend` branch. Enter the Atlas connection string as `MONGODB_URI`; Render generates `JWT_SECRET` and sets `NODE_ENV=production`.

Before using the online app, create its sample account and data in Atlas. For a coursework demo, run `npm run seed` locally with `MONGODB_URI` temporarily set to the Atlas connection string and your chosen `SEED_ADMIN_NAME`, `SEED_ADMIN_EMAIL`, and `SEED_ADMIN_PASSWORD`. Keep the Atlas URI and all passwords private. After deployment, check `/api/v1/health` and `/api/v1/ready` on the Render URL.

