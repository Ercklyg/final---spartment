# Isolated revision testing

Status: the isolated Supabase database, Render backend and separate Vercel
frontend are deployed and verified using synthetic records.
Frontend: https://spartment-revisions-staging.vercel.app
Backend: https://spartment-revisions-staging.onrender.com
Supabase staging reference: qgtuqonibhnimrfibwdw.
Production and warehouse projects must remain unchanged. Use Free resources only
and retain staging for review until the user requests removal.

`scripts/prepare-staging.mjs` exports a separate source tree under workspace `tmp/`.
It rewrites only that copy's frontend API destination, adds a visible staging
label and noindex controls, and emits configuration templates without credentials.
Draft hostnames are proposals, not deployed URLs. Regenerate the package with the
actual assigned origins and isolated Supabase reference before deployment.

For a fresh empty Supabase project, apply the generated baseline, record the
snapshot migration versions, then apply subsequent migrations in order as listed
in the generated manifest. Do not apply the baseline to an existing application.
Deploy create-tenant, recovery-state and email-change functions using new
project-specific server credentials. Set matching recovery secrets on the backend
and functions. Keep AI recommendations disabled until free quota is verified.
Use the default hosted recovery email template on the Free plan. Custom template
changes were rejected by Supabase's Free/default-mail-provider restriction.

After verifying the Free plan, configure a private JSON context under `tmp/` with
frontendUrl, backendUrl, projectRef, freePlanVerified=true and serviceKey.
Never commit this file or include it in evidence. Set STAGING_CONTEXT_FILE to its
absolute path. Run `node scripts/seed-staging.mjs` from Backend only against the
new project. It checks the public staging marker before provisioning synthetic
accounts. Auth creation confirms synthetic addresses without sending email.

Run `npx playwright test --config playwright.staging.config.js` from Backend after
the seed completes. The tests use actual network requests and saved synthetic
credentials; no API mocking is configured. Use a fresh seed/context for each run:
the financial tests create bills and are intentionally not repeatable against the
same records. Browser artifacts go under outputs/system-revisions/staging.
Treat traces as private because they can contain synthetic login details.

The live checks cover account isolation, browser login/navigation,
partial payments, retry protection, rejected overpayments, bill adjustments and
collection reconciliation, reservations, renewals, private file ownership and
resolution, and notification acknowledgement. All 12 desktop/mobile checks
passed; two login/layout screenshot retests also passed. Ten unsigned network
checks and the full inquiry-confirmation flow passed. Four operations were timed
ten times each through the actual frontend/API/database, with no HTTP failures.
Other integration requirements remain pending
until tested and recorded. Newly seeded backdated payments do not establish
historical knowledge at their original payment dates; never backdate audit times
to make historical forecasts appear verified.

Validation on December 10, 2026: all 236 backend tests passed,
including the fresh baseline plus 30 subsequent migrations; frontend build passed
with the existing bundle-size warning. Local and live evidence are recorded
separately under outputs/system-revisions/evidence and staging.
The initial real tenant setup failed because the announcement-history trigger
ran an UPDATE without WHERE under hosted REST safe-update enforcement. Migration
202612100001 fixes that operation by updating only changed counts, without
disabling the protection. Actual tenant creation and subsequent workflows passed.
Unavailable utility or identity documents remain pending; verbal confirmation is
recorded separately in the revision evidence.
