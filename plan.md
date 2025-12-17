# SQL Simplify (MVP) — Plan

## Goal
Users securely connect a **PostgreSQL** database, type **natural language** questions, the app uses **AI (OpenAI via Emergent universal key)** to convert to **read‑only SQL**, runs it, and displays results as **table / bar / line**. App includes **Emergent OAuth** authentication, per-user secure workspace, and **Stripe** payments for a **$10/month “SQL Simplify Pro”** plan with a **7‑day trial**.

---

## Architecture
- **Frontend**: React + Tailwind + shadcn/ui
  - Pages: Landing, Login, AuthCallback, Dashboard, Billing
  - Charts: Recharts
  - API client: Axios with `withCredentials: true`
- **Backend**: FastAPI
  - MongoDB via Motor
  - Emergent OAuth session exchange
  - OpenAI (via `emergentintegrations`) for NL→SQL generation
  - PostgreSQL execution using `asyncpg`
  - Stripe Checkout using `emergentintegrations.payments.stripe.checkout`
- **Database**: MongoDB collections for users, sessions, connections, queries, payments, subscription

---

## Security & Workspace Model
### Authentication
- Login is handled by **Emergent Google OAuth**.
- Backend stores `session_token` in **httpOnly** cookie (`SameSite=None`, `Secure=True`) and in `user_sessions` collection with expiry.
- All workspace data is scoped by `user_id` (custom UUID, never Mongo `_id`).

### Database Connection Security
- Users paste **PostgreSQL connection string**.
- Backend stores it **encrypted** using Fernet (cryptography).
- Connection string is **never returned** to frontend.

### Query Safety (Read-only)
- Enforce **SELECT-only** in two layers:
  1) SQL text validation (no multi-statement, no DDL/DML keywords).
  2) PostgreSQL transaction set to **readonly**.
- Hard cap: **max 100 rows**.

---

## Data Model (MongoDB)
### `users`
```json
{ "user_id": "user_xxx", "email": "", "name": "", "picture": "", "created_at": "", "trial_expires_at": "" }
```

### `user_sessions`
```json
{ "session_token": "", "user_id": "", "expires_at": "", "created_at": "" }
```

### `db_connections`
```json
{ "connection_id": "conn_xxx", "user_id": "", "name": "", "encrypted_connection_string": "", "schema_notes": "", "created_at": "", "updated_at": "" }
```

### `query_history`
```json
{ "query_id": "qry_xxx", "user_id": "", "connection_id": "", "prompt": "", "sql": "", "created_at": "" }
```

### `payment_transactions`
```json
{ "transaction_id": "pay_xxx", "user_id": "", "plan": "pro_monthly", "amount": 10.0, "currency": "usd", "session_id": "", "status": "initiated|paid|failed|expired", "payment_status": "", "created_at": "", "updated_at": "" }
```

### `subscriptions`
```json
{ "user_id": "", "status": "trialing|active|inactive", "current_period_end": "", "source": "trial|stripe", "updated_at": "" }
```

---

## Backend APIs (all under `/api`)

### Health
- `GET /health` → `{ ok: true }`

### Auth (Emergent OAuth)
- `POST /auth/session` body: `{ session_id: string }`
  - Exchanges session_id with Emergent, upserts user, creates session, sets cookie
- `GET /auth/me` → current user + subscription status
- `POST /auth/logout` → clears cookie + deletes session

### Connections
- `POST /connections` body: `{ name, connection_string, schema_notes }`
- `GET /connections` → list user connections (no secrets)
- `DELETE /connections/{connection_id}`
- `POST /connections/{connection_id}/test` → runs `SELECT 1`

### AI SQL + Query execution
- `POST /queries/generate` body: `{ connection_id, prompt }` → `{ sql }`
- `POST /queries/run` body: `{ connection_id, sql }` → `{ columns, rows, truncated }`
- `POST /queries/nl-run` body: `{ connection_id, prompt }` → `{ sql, columns, rows, truncated }`
- `GET /queries/history?connection_id=...` → last 50

### Billing (Stripe)
- `POST /billing/checkout` body: `{ origin_url }` → `{ url, session_id }`
- `GET /billing/checkout/status/{session_id}` → status + updates DB
- `GET /billing/subscription` → `{ status, current_period_end }`
- `POST /webhook/stripe` → webhook handler

---

## Frontend Flows
### Landing
- Product pitch + CTA “Sign in with Google”.

### Auth
- `/login`: redirects to Emergent OAuth.
- `/auth/callback`: reads `#session_id=...`, calls backend `/api/auth/session`, then navigates to `/dashboard`.

### Dashboard
- Connection management (create/test/delete).
- Query composer:
  - Prompt input
  - “Generate SQL” → preview SQL
  - “Run” → execute + show results
  - Result visualization switch: Table / Bar / Line
  - CSV export
- Pro gating:
  - If subscription inactive and trial expired → show upgrade banner + disable Run

### Billing
- Shows plan status and a “Upgrade to Pro ($10/mo)” button.
- After Stripe redirect, polls `/api/billing/checkout/status/:session_id`.

---

## Testing Approach
- Backend: smoke test auth endpoints (me returns 401 when not logged in), connections CRUD, query validation blocks non-SELECT, run returns <=100 rows.
- Frontend: Playwright flow
  - Landing → Login redirect present
  - Simulate session cookie via testing playbook
  - Dashboard loads, create connection form validation, prompt input renders, Run disabled when not subscribed.
- Stripe: create checkout session endpoint returns URL; status endpoint handles unknown session gracefully.
