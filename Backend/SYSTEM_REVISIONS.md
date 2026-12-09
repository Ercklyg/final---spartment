# System revision implementation and verification

This change addresses the system portion of the December revision sheet. It does
not certify the authenticity of tenant identities, historical utility bills, or
administrator assessments.

## Application changes

- Lease renewal extends an active lease's end date, preserves its agreed rent
  and bills, and records previous/end dates, reason, operator and time.
- Bill adjustments preserve the original/revised charges and responsible user.
  They reject stale edits, duplicate operation IDs with different payloads,
  invalid amounts, and reductions below payments already received.
- Room status changes use a locked compare-and-set operation. Occupied status
  requires an assignment. An administrator can confirm a reserved room through
  Add Tenant; the reservation becomes occupied within the assignment transaction.
- Billing months must overlap the lease, with the existing month-end due date.
  Partial payments remain supported. For mid-month move-in or departure, the
  administrator enters the amount agreed with the landlord; no automatic
  proration is applied, and the recurring monthly rent remains unchanged.
- Date-range collections use inclusive payment dates. Their PDF uses the same
  receipt snapshot as the displayed table, including payments against older bills.
- Historical forecast inputs stop at Manila midnight before each target month.
  Late receipts and backdated entries created later cannot enter those inputs.
  Payment correction history restores amounts/dates known at that boundary.
  Actual totals use a separately stated evaluation cutoff. Imported records cannot
  establish earlier knowledge merely because their payment dates are backdated.
- Administrators can confirm a completed zero-collection month with a source and
  reason. Its confirmation time prevents it from rewriting earlier knowledge.
- The risk rule is still two late bills within six months. An unpaid bill due
  today does not count as late. The removed Collection Health section is omitted
  from CSV; required payment-risk details remain.
- New tenant forms generate a separate cryptographically random temporary
  password for each account instead of sharing one known default password.

## New interfaces

All these endpoints require an authenticated administrator. Amounts use PHP with
at most two decimal places. Operation IDs are UUIDs retained on uncertain retries.

| Endpoint | Input |
| --- | --- |
| POST `/api/tenants/:id/renew` | `id`, `leaseId`, `expectedEnd` (nullable date), `end`, `reason` |
| POST `/api/billing/bills/:id/adjustments` | `id`, `rent_amount`, `electricity_amount`, `water_amount`, `reason`, `expected` (original three amount fields) |
| GET `/api/billing/bills/:id/adjustments` | Returns authorized adjustment history |
| PATCH `/api/rooms/:id/status` | `status` (`available`, `reserved`, `maintenance`), `expected` (previous status) |
| GET `/api/analytics/collections?from=YYYY-MM-DD&to=YYYY-MM-DD` | Returns inclusive receipt rows, count, total, dates and snapshot time |
| POST `/api/analytics/zero-months` | `month` (first day of completed month), `reason` |

The existing `forecast_payments` RPC remains compatible. The application uses
the new admin-only `forecast_payment_history` RPC with payment creation times,
correction history and dated zero-month confirmations. The existing
`collectionHealth` JSON property remains an internal compatibility field for
payment-risk consumers; it is not the removed dashboard/export feature.

## Run checks

```powershell
cd Backend
npm test
npm run test:revisions
npm run test:e2e
cd ../Frontend
npm run lint
npm run build
```

The Node test runner uses two concurrent files because starting many PGlite
instances at once exhausted memory on the test computer. Browser tests use
mocked API fixtures. The SQL suite runs the baseline schema and the new migrations
with synthetic auth helpers; this is not Supabase Auth integration.

For independent-connection PostgreSQL concurrency checks, initialize a disposable
cluster under `tmp/system-revision-pgdata`, owned by the current Windows user,
with the installed PostgreSQL 18 `initdb`. Start it bound to `127.0.0.1:55439`
and use the dedicated local role `spartment_test`. Then, from the repository root:

```powershell
node Backend/scripts/verify-revision-concurrency.mjs
```

The script creates a uniquely named synthetic database. It has no remote database
or production credential inputs. `REVISION_PSQL` can override the local psql
executable. The cluster should be stopped after the checks. Its evidence names
the engine, database, synthetic dataset, actual concurrency results and ten-repeat
local measurements. Local timings include psql process/connection overhead and
are not browser, API, Gemini or production timings.

## Release sequence and remaining evidence

1. Apply `202612090001_system_revisions.sql`, then
   `202612090002_payment_risk_boundaries.sql` to an isolated Supabase project
   already at the repository's previous migration level.
2. Deploy the revised `create-tenant` function to that project, then the backend
   and frontend. Keep all test configuration pointed at the isolated project.
3. Verify real admin/tenant/guest authentication, new operations, protected files,
   financial reconciliation and notifications through that deployment.
4. Use authorized operational records for real-month forecast/risk evaluation and
   have the administrator assess recommendations. Obtain the landlord's
   supporting utility/tenant records and confirm actual client resolution.
5. Before production release, back up the database and private attachments using
   OPERATIONS.md. Apply the migrations before deploying the function/API/UI.
   Verify that charges, payments and lease counts are unchanged by migration.

The first migration renames the old bill writer and restricts its grants; new
billing uses its checked wrapper. New audit and zero-month tables are additive.
Do not drop audit records to roll back. An application rollback alone may not
work because direct room-status updates are intentionally revoked. Restore the
prior API and database grants/function contract together only through a reviewed
rollback, preserving all financial data and audit records.

No production database changes or deployment were performed by the local tests.
Items needing genuine source evidence remain open in the revision register.

## User-relayed verbal confirmation

The user reports that the landlord verbally confirmed the rules and tenant names,
but no original bills, identity records, interview recording or signed confirmation
were supplied. The date of the landlord conversation was not provided.

- Mid-month rent uses an agreed amount entered by the administrator.
- The user's brief reply "yes" is understood as landlord review of disputed
  bills and correction of confirmed errors through the audited adjustment/payment
  correction workflow. A collection pause, refund rule or automatic risk exclusion
  was not specified and is not assumed.
- The names and utility entry method are recorded as verbally confirmed through
  the user. Historical amounts and identities remain unverified against documents.

These statements are client-reported requirements, not observed test results or
independent verification. See `outputs/system-revisions/evidence/client-verbal-confirmation.json`.
