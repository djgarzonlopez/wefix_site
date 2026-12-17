# FIX-55 — Deployment, activation and rollback

## 1. Prepare the receiver, not the Google infrastructure

This runbook is for the independent WeFix website, never the control host.
The application does not need Google API credentials, a new MCP server or
a server-side analytics proxy. GTM_CONTAINER_ID is the existing protected
production GitHub variable; the intended value is GTM-KP4VPD6Z.

The fixed root receiver /usr/local/sbin/wefix-deploy is installed separately
from releases. It must support the optional GTM_CONTAINER_ID key before
a deployment can carry a nonempty ID. A blank or absent value is now
omitted on the wire, so the earlier Stripe-capable receiver (for example
the reviewed source at 6781cb37e6341f66e49f335e54b0438ec8429607) can still
accept that inventory. This does not imply compatibility with arbitrary
older receiver versions. The current receiver accepts both inventories.
No other secret/configuration validation has been relaxed.

If the website has not yet been enrolled, follow tagged-deployment.md and
install the latest reviewed receiver at initial enrolment instead of
performing an upgrade. If the receiver is already the reviewed version,
no replacement is necessary.

## 2. One-time operator upgrade (no application deployment)

Use the trusted human operator channel described in tagged-deployment.md.
No new sudo permission, no remote curl-to-root, no GitHub job replacing
the receiver, and no broad SSH access for analytics.

1. Pause production deploy dispatches and ensure no workflow, host receiver
   invocation or other privileged maintenance is running or queued.
   Keep this maintenance exclusion until the operator checks are complete.
2. On the trusted workstation, obtain both files from the exact reviewed
   revision with green CI: deploy/website/release.py and
   deploy/website/upgrade-receiver.py. Record their SHA-256 hashes.
   Identify the installed receiver's prior approved source from enrollment
   evidence; calculate its SHA-256 from that source independently. Do not
   simply approve whatever hash the host currently reports.
3. Using the established authenticated operator channel, transfer both files
   to a root-only staging directory on the independently verified website
   host. Make both root:root 0600. Verify their hashes against the workstation
   before executing the maintenance utility. Never run from a shared or
   deploy-user-writable staging directory. If host enrollment evidence or
   the prior hash is unknown, stop and reconcile before continuing.
4. In a trusted root shell, set STAGE to that root-only staging directory,
   OLD to the approved installed receiver SHA-256 and NEW to the reviewed
   replacement receiver SHA-256. Run the read-only preflight:

       /usr/bin/python3 -I "$STAGE/upgrade-receiver.py" \
         --candidate "$STAGE/release.py" --expected-old "$OLD" --expected-new "$NEW"

   Expect WEFIX_RECEIVER_PREFLIGHT=PASS or WEFIX_RECEIVER_ALREADY_CURRENT.
   On HOLD, investigate; do not bypass the guard.
5. After reviewing the preflight, repeat with --apply:

       /usr/bin/python3 -I "$STAGE/upgrade-receiver.py" \
         --candidate "$STAGE/release.py" --expected-old "$OLD" --expected-new "$NEW" --apply

   The maintenance utility rechecks the host marker, refuses pending or
   stale candidates, acquires the existing deployment lock, verifies both
   revisions, stores a root-only copy of the old receiver at
   /var/backups/wefix/wefix-deploy.<OLD>.py, atomically installs the new file,
   and verifies the installed bytes. Expected output:
   WEFIX_RECEIVER_UPGRADE=PASS or WEFIX_RECEIVER_ALREADY_CURRENT.
   Preflight is a snapshot, not an exclusive lock; pausing dispatches is
   essential because already-started receiver processes may hold old code.
6. Verify owner/mode and installed checksum, and confirm the dedicated
   deploy user's sudo command remains the same no-argument command.
   Do not print runtime env files or change the deploy identity. Confirm
   existing website readiness and exact release identity if deployed.
   Record the redacted old/new hashes and result in FIX-55 and resume
   normal reviewed deployments. No website restart, credentials, Docker
   changes or public DNS/edge changes are part of this maintenance.

If the helper replacement fails before any expanded-payload deployment,
inspect the protected state and restore only a verified backup via the
same preflight and apply procedure with old/new hashes reversed and the
root-only backup as candidate. Do not downgrade to a receiver that cannot
accept the required inventory after the expanded configuration is in use.
Never remove a pending witness to force a retry. The database is not
restored by receiver maintenance.

## 3. Deploy the dormant implementation

Keep analyticsPolicyApproved false in server/analytics.mjs. The runtime
variable may be present after receiver upgrade; it cannot activate the
closed source gate. Use the existing exact reviewed tag/digest workflow,
green PR and main CI, and all existing private deployment acceptance
requirements. A retry of unchanged reviewed source reuses its verified image;
a changed source uses a new stable tag. Do not move an existing tag.

Verify release readiness on the website host at 127.0.0.1:8082, not at a
public private-health endpoint. Verify the landing, privacy and cookie-policy HTML with
no consent cookie and with the fixture cookie
__Host-wefix_analytics_v1=accepted: no analytics-consent element, no
analytics-consent.js reference, no GTM/GA origin in CSP, and no Google
requests in a fresh browser. Repeat against the public domain only once
the independent website cutover is approved. A static Pages response or
missing security headers is not proof of the dynamic release.

## 4. Activation gates — separate approval and release

- FIX-19 approved: data controller/privacy notice, optional analytics
  purpose, 180-day proposed preference duration, actual GA cookie names and
  lifetimes, GA retention, transfer/processor disclosures and withdrawal.
  The current privacy and cookie documents are drafts and describe the dormant/proposed state; replace them with approved accurate disclosures.
- Actual WeFix GA4 property and web measurement ID confirmed. Separate
  mAIstudio destinations. Advertising, enhanced measurement, automatic
  page views and automatic form/click tracking disabled.
- Review GTM workspace setup; export previous version; verify native
  tag parameters, consent initialization, explicit additional analytics
  consent and exact three landing event mappings. The generator produces
  a recipe, not a verified import archive.
- Use isolated test property/container and browser network acceptance
  before live publication. Verify no pre-consent or rejected requests,
  consent withdrawal (including active and background tabs, blocked cookie
  storage, pending requests), no URL/PII leakage (including arbitrary fragments), correct page/CTA/waitlist
  events, no advertising or test revenue. Test keyboard/mobile settings.
  No temporary production CSP widening or unreviewed debug deployment.
- Publish only the approved WeFix version with an authorised publisher.
  Record container version, measurement ID and test evidence. Keep the
  source gate closed until all gates pass.
- A separate reviewed activation PR must replace the draft disclosure
  with approved text and explicitly open the source policy gate. Run CI
  and deploy a new reviewed tag. Recheck public TLS, header policy, consent,
  request payloads and GA4 DebugView/Realtime with controlled test traffic.
  Verify customer service unaffected and record activation evidence.

The initial scope is landing analytics only. No GTM on support, payment
or photo pages. Full photo tool funnel remains a separate integration
with the incumbent tool/native migration. Do not close FIX-55 as full
funnel complete on landing-only evidence.

## 5. Disable / rollback

If an issue is detected, coordinate immediate GTM rollback to the last
reviewed safe non-collecting version (or create/publish a reviewed
non-collecting version if no safe prior version exists). Remove or blank
GTM_CONTAINER_ID in the protected GitHub environment and rerun Deploy
Production for the current reviewed tag, if otherwise healthy and
compatible. A blank ID blocks rendering and CSP allowances even when
the source gate is open. Do not edit the protected env file manually
or reuse/move tags. If an application code rollback is required, merge
a reviewed revert or closed-gate fix and release with a new stable tag.

The normal deployment transaction separately attempts application/config
rollback if a replacement fails; it does not restore the database.
Inspect any pending witness and reconcile before retrying. Keep the
upgraded backwards-compatible receiver.

An already-open page can retain loaded Google code until navigation;
a GTM publish or a server redeploy does not instantly revoke every
cached runtime or delete existing cookies or previously collected data.
Coordinate an explicit incident/privacy response and cookie/data cleanup
as appropriate. Preserve consent records according to the approved policy.
Recheck fresh browser requests, disabled HTML/CSP, application readiness,
and that the incident is resolved before any reactivation.

## Evidence to record (no secrets or customer data)

Reviewed PR and tag/SHA/digest; CI links; installed receiver hash and
maintenance outcome; FIX-19 approval; GA property/stream and GTM version;
test evidence by scenario; operator/approval date; rollback target and
verification. Keep customer identifiers, raw cookie values, credentials,
and real photo URLs out of tickets and shared artifacts.
