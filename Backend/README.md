# Spartment backend

The system revision changes, interfaces, verification limits and release sequence
are documented in [SYSTEM_REVISIONS.md](SYSTEM_REVISIONS.md).

Operational backup, restoration, deployment and incident procedures are in
[OPERATIONS.md](OPERATIONS.md).

Tenant email-change setup and verification are in [EMAIL_CHANGE.md](EMAIL_CHANGE.md).
Apply migrations through `202611080002_email_change_new_mailbox_only.sql` before running this backend;
session validation requires its `current_session_active()` database function.

The application now uses this flow:

Frontend React -> Express API -> Supabase Auth / database / protected functions

## Start both applications

In one terminal:

```powershell
cd Backend
npm run dev
```

In another terminal:

```powershell
cd Frontend
npm run dev
```

Express listens on http://127.0.0.1:5000. Frontend/.env.local contains only
VITE_API_URL=/api for its server connection through Vite's development proxy. The frontend has
no Supabase SDK, credentials, database queries, or RPC calls. Frontend lib files
are HTTP wrappers, React hooks and display/receipt formatting only.

Backend/.env contains SUPABASE_URL, SUPABASE_ANON_KEY, PORT, HOST,
FRONTEND_ORIGIN, IDLE_TIMEOUT_MINUTES and the VAPID web-push keys. Keep VAPID_PRIVATE_KEY server-only
and configure the same stable key pair in Render. The URL and Supabase public key remain server-side. The hosted protected
create-tenant function uses its own server-provided service-role credentials.
Never place a service-role key in browser code.

## Structure

- server.js: server startup and security/error middleware.
- routes/: authentication, public, tenant and administrator endpoints.
- controllers/: HTTP request/response handlers.
- services/: application operations and validation.
- models/: all database access, account/billing calculations and report generation.
- config/: per-request Supabase client using the verified caller token.
- middleware/: bearer token verification, role checks and error handling.
- supabase/: migrations, RLS policies, transaction functions and Edge Functions.

Normal application operations use each user's token and enforce database RLS.

## Forgotten-password recovery

The login page includes email recovery for tenants and admins and a separate `/reset-password` page.
Finish the Supabase redirect URL and email template configuration described in
[supabase/PASSWORD_RECOVERY.md](supabase/PASSWORD_RECOVERY.md). The backend handles
email requests, recovery-token verification and password updates. SMTP credentials
stay in Supabase. Migration 007 adds private storage for encrypted recovery
sessions and per-email request counters. Hosted storage also requires the
protected `recovery-state` function and server-only keys described in that guide.

## Frontend API routes

Public: POST /api/auth/login, POST /api/auth/refresh, GET /api/public/rooms,
POST /api/public/inquiries.

Guest general messages use POST /api/public/messages with a stable submission ID
and form fields fullName, email, contact, subject, and message. Name, subject,
message, and at least one contact method are required. Tenant general requests
continue to use the authenticated request endpoint.

Before deploying the guest-message code, apply migration
`202611230001_guest_general_messages.sql`. It preserves existing room inquiries,
adds general-message fields, permits phone-only general messages, and updates
the administrator request workspace. Deploy backend and frontend after the migration.

For announcement history and the tenant popup, also apply
`202611230002_announcement_history.sql` before deploying. This fills missing
announcement notifications for active tenants and
delivers retained announcements whenever a tenant assignment becomes active.
Existing read states are preserved unless announcement content changes.
Tenant-only GET /api/notifications/announcements provides paginated unread
announcements. POST /api/notifications/announcements/:id/acknowledge requires
the displayed revision and acknowledges only the caller's matching notification.
The in-app popup works without browser-notification permission. Later keeps items
unread and dismisses their current revisions for the login session; sign-out clears
that UI state. No production announcements are created by the migration.

Authenticated: GET /api/auth/profile, POST /api/auth/logout,
POST /api/auth/password, GET /api/account, GET /api/billing,
GET /api/payments/:id/receipt, GET /api/requests, POST /api/requests/submit,
GET /api/notifications, POST /api/notifications/read.

Administrator: GET/POST /api/tenants, GET/POST /api/rooms,
POST /api/tenants/:id/move-out,
GET /api/tenants/:id/leases,
PATCH /api/rooms/:id/status, GET /api/billing/workspace,
PATCH /api/rooms/:id, DELETE /api/rooms/:id,
POST /api/billing/bills, POST /api/billing/payments,
POST /api/payments/corrections, GET /api/payments/:id/corrections,
GET /api/requests/workspace, PATCH /api/requests/:id,
PATCH /api/inquiries/:id, GET /api/analytics?month=YYYY-MM&period=Monthly.

Room listing edits cover building, room number, floor, size, monthly rate,
capacity and description; they do not change existing lease rents or occupancy.
Deletion is blocked for rooms referenced by tenant assignments, leases or requests.
Existing databases need migration `202609140001_room_management.sql` for the room
edit/delete permissions (run `npm run db:preview`, then `npm run db:push`).
Migration `202609140003_room_size_14.sql` expands supported room sizes to 8–14 sqm,
matching the add/edit form and backend validation.

The browser sends HttpOnly session cookies; access and refresh tokens are never
returned in login JSON or stored by frontend JavaScript. Requests include a custom
CSRF header and are checked against FRONTEND_ORIGIN. Refreshing an expired session
goes through Express. See [SECURITY.md](SECURITY.md) for login limits, cookie flags,
database permissions and same-origin proxy configuration. Sign in again once
after upgrading from the former localStorage session.

## Database setup and tenant lifecycle

See [supabase/SETUP.md](supabase/SETUP.md) for a complete fresh-project schema
and the migration workflow for an existing database. `npm run db:schema` exports
schema definitions only from the linked project; it does not export account data.

The move-out endpoint requires an administrator and the following JSON:

```json
{
  "id": "a-new-operation-uuid",
  "leaseId": "the-current-active-lease-uuid",
  "date": "2026-09-13"
}
```

The effective date cannot be in the future or before move-in. Reuse the same
operation ID and payload when retrying an uncertain request. The transaction
checks the expected active lease, releases the room, records an audit event and
notifies the tenant. Move-out archives the assignment; account, previous leases,
bills and payments remain available.

After move-out, tenants retain their notification history, payment confirmations
and corrections, and reminders for outstanding bills covering their tenancy.
Reminders stop once a bill is settled; billing periods after the lease ended
are excluded from individual and bulk reminders. New announcements and edits
to earlier announcements do not alert former tenants. Existing open requests
still send updates, including final resolution; later edits while a request
remains resolved do not alert former tenants. Reopened requests send updates again.
Apply migration `202611200001_former_tenant_notifications.sql` through the normal
database migration workflow to activate these rules.

Resource lists support `offset` and `limit` (up to 1000). Workspace readers fetch
multiple database pages so room, inquiry, request and correction lists are not
silently cut off at Supabase's response limit. Invalid sessions return 401;
temporary Auth or profile lookup failures return 503 without forcing sign-out.

The tenant directory accepts `status=All|Paid|Pending|Overdue` and searches
building names along with names, emails, phone numbers and room numbers.
Pending includes partially paid accounts with no overdue amount; accounts with
no bills appear under All. Status filters apply before pagination and counting.
Apply `202611200002_tenant_payment_filters.sql` before deploying this API update.

## Performance queries

Migration 008 moves analytics and tenant balance calculations into RLS-protected
database functions and adds indexes for billing dates and ordered lists.
The dashboard no longer downloads seven complete tables; CSV detail is retrieved
only when Export is clicked. Existing historical cutoff and payment-date rules
are preserved. Outstanding and selected-month detail remains available in reports.

- `GET /api/tenants?offset=0&limit=25` returns `data`, `total`, `offset`, `limit`.
- `GET /api/billing/workspace?month=2026-09&type=rent&status=All&search=&offset=0&limit=25`
  returns a page plus totals for the entire month/type. Search and status filtering
  happen before pagination. `GET /api/billing/leases` loads form options separately.
- `GET /api/notifications?offset=0&limit=25` returns a page, total unread count and
  `asOf`. Send that timestamp as `before` for subsequent pages. Mark-all requests
  use `{all:true,before:asOf}` and include unloaded notifications through that cutoff.
- These page endpoints accept limits from 1 to 100; the screens request 25.
- `GET /api/analytics?...&export=csv` requests full CSV detail on demand.

Account and notification operations reuse the middleware's verified user. All
database operations continue to use the caller's token and RLS. No report data
is cached across users. The older unfiltered billing workspace remains compatible
with existing clients, while the admin screen uses the paged endpoint.

## Browser workflow tests

Run `npm run test:e2e` from `Backend/` to exercise critical browser flows in
installed Chrome at desktop and mobile viewport sizes. The suite intercepts API
requests with deterministic fixtures, so it never changes hosted tenants, bills,
requests or authentication accounts.

Current coverage verifies invalid and successful administrator sign-in,
authenticated navigation, server-side request filtering and pagination, and
saving a maintenance-request status update. Use `npm run test:e2e:headed` to
watch the browser. Failure screenshots, videos, traces and HTML reports remain
local and are excluded from Git.

## Production monitoring

### AI recommendation failures

`POST /api/analytics/recommendations` adds a safe `failureCode` when generation
fails. The panel distinguishes credentials, configuration, quota, timeout,
reporting-record and storage errors. Render logs each attempted model with the
HTTP status, provider code/reason and a safe summary; raw provider messages,
prompts and API keys are never logged. Model-specific request errors can use the
fallback model; invalid credentials and exhausted quota stop immediately.
`FAILED_PRECONDITION` stops immediately too, with separate location, billing or
account-eligibility messages. Changing models cannot resolve a project prerequisite.

Saved recommendations and their original generation dates survive failures.
Detailed provider classifications apply to the generation attempt; later reads
use the existing durable quota/unavailable status. After correcting configuration,
click **Try again** to force a new attempt. Reloading does not consume another
Gemini request. No new database migration or environment variable is required.

### Request monitoring

Render checks `GET /health` using `healthCheckPath` in the repository's
`render.yaml`. The response contains only service status and process uptime; it
does not query Supabase or expose configuration, so frequent platform checks stay
cheap. Every response also receives an `X-Request-ID` correlation header.

Requests taking at least `SLOW_REQUEST_MS` (1500 ms by default) produce a
structured `[slow-request]` warning in Render logs. Unexpected or reportable
provider failures produce `[request-error]` logs containing the same request ID
and a separate public error reference. Search either value in Render logs to
trace a failed request without logging credentials, cookies, request bodies or
tenant data.

For an external availability alert, create a free uptime monitor against the
deployed backend `/health` URL at a five-minute interval. Keep database health
out of that high-frequency check; Supabase failures are already captured by the
request error logs and this avoids unnecessary database usage.
