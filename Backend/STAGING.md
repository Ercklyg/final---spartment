# Isolated revision testing

Status: prepared locally; no staging resources or deployment have been verified.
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

After verifying the Free plan, configure a private JSON context under `tmp/` with
frontendUrl, backendUrl, projectRef, freePlanVerified=true and serviceRoleKey.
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

The prepared live checks cover account isolation, browser login/navigation,
partial payments, retry protection, rejected overpayments, bill adjustments and
collection reconciliation. Other online integration requirements remain pending
until tested and recorded. Newly seeded backdated payments do not establish
historical knowledge at their original payment dates; never backdate audit times
to make historical forecasts appear verified.

Local preparation validation on December 10, 2026: all 235 backend tests passed,
including the fresh baseline plus 29 subsequent migrations; frontend build passed
with the existing bundle-size warning. These results are not cloud test results.
Unavailable utility or identity documents remain pending; verbal confirmation is
recorded separately in the revision evidence.
