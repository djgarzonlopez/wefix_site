# FIX-55 — WeFix GTM workspace setup

This is a non-publishing workspace recipe for GTM-KP4VPD6Z. It is intentionally
not a claimed Google-compatible container import: native tag template parameter
names must be confirmed against a real export from the destination workspace.
No GA4 ID has been supplied yet. No production tag is enabled.

Generate the reviewable JSON:

    node deploy/analytics/generate-gtm-plan.mjs G-YOURREALID > wefix-gtm-plan.json

Use the actual GA4 web stream measurement ID. Verify it belongs to WeFix.

## Create a workspace

1. Open the WeFix container; create a dedicated FIX-55 workspace. Export the
   current version for rollback and inspect existing tags and destinations.
2. Create data layer variables WF - Page location and WF - Page referrer
   (version 2, keys page_location and page_referrer).
3. Create a Custom Event trigger named WF - Landing page view for the exact
   event wefix_page_view. Do not use All Pages or a regex matching other events.
4. Create native Google tag WF - Google tag with the actual measurement ID.
   Set send_page_view=false, allow_google_signals=false,
   allow_ad_personalization_signals=false, page_location=https://wefix.pics/
   and blank page_referrer. Require additional analytics_storage consent.
   Fire once per page; do not attach an independent All Pages trigger.
5. Create native GA4 Event tag WF - GA4 page_view with event name page_view,
   same measurement ID and explicit page_location/page_referrer variables.
   Require additional analytics_storage consent. Fire on the custom event,
   once per event. Under tag sequencing use the Google tag as setup and stop
   the event tag if setup fails.
6. The website itself queues a denied default and then grants only
   analytics_storage, and only when the consent cookie reads accepted at load
   (GTM never loads otherwise). Every measurement tag must still require
   additional analytics_storage consent. The template below is optional
   defence in depth.
   Create a native **Tag Template** named WF - Consent. Under Fields add a
   text input named mode; enter either initialize or withdraw in each tag
   instance. Paste the entire reviewed deploy/analytics/consent-template.js
   source into Code. Under Permissions allow reading only the literal
   __Host-wefix_analytics_v1 cookie and write access only to analytics_storage,
   ad_storage, ad_user_data and ad_personalization. Do not grant network,
   data layer, arbitrary cookie or global access.
   Create two instances: WF - Consent initialization with mode initialize,
   fired on Consent Initialization - All Pages; WF - Consent withdrawal with
   mode withdraw, fired on the exact Custom Event wefix_consent_withdrawn.
   Neither consent tag requires additional consent to execute. The withdrawal
   event must never be attached to a measurement tag. The browser queues only
   a denied default and, on withdrawal, a denied update plus the explicit
   withdrawal event. Only the native template grants analytics, based on a
   fresh literal cookie read. Never use Custom HTML for this template.
   Run the template in GTM's editor/test environment and compare behaviour
   to tests/gtm-consent-template.test.mjs. See
   https://developers.google.com/tag-platform/tag-manager/templates/consent-apis
7. Export the unpublished workspace and compare to the recipe. Resolve native
   template parameter differences and numerical tag/trigger references before
   generating any actual import archive.

## GA4 and acceptance

Disable enhanced measurement, Google signals, user-provided data, advertising
and automatic page views; confirm no secondary destination or URL passthrough.
Approve retention and consent lifetime in FIX-19. Test in an isolated setup
before any production publication. Verify no GTM/GA request before consent,
on rejection or sensitive routes, or after withdrawal/reload. Inspect
payloads for URL, referrer, identifiers and duplicate events. Verify no test
payment revenue. The app code must still retain its closed policy gate.

The three instrumented landing events are mapped independently:
- wefix_page_view -> page_view (manual page view)
- photo_tool_open_requested -> photo_tool_open_requested (CTA intent only)
- waitlist_joined -> waitlist_joined (successful endpoint response, not unique signup)

For each additional event, repeat steps 3 and 5 using the exact event name
and corresponding GA4 tag. Require analytics_storage, retain explicit page
context and sequence the same Google tag. Do not add a generic catch-all
trigger or automatic form/click collection. Do not mark these as key events
without agreeing reporting semantics. Do not configure upload, signup,
processing or purchase conversion tags until the actual customer journey
emits those events with consent and verified semantics.

Google consent docs:
https://support.google.com/tagmanager/answer/10718549
https://developers.google.com/tag-platform/tag-manager/templates/api

## Product binding and proposed privacy settings

The production runtime only admits GTM-KP4VPD6Z or an empty identifier.
A container replacement requires a reviewed source change and destination
verification; it is not an environment-only cross-product switch. The
offline harness can explicitly inject a separate test ID. This is not a
public runtime override. Verify that every destination in the actual GTM
container belongs to WeFix; the ID guard alone cannot prove tag routing.

The recipe proposes cookie_domain=none (host-only), cookie_expires=15552000
(180 days), and cookie_update=false (not renewed on each visit). Configure
GA4 event/user-level data retention to two months and turn off resetting
user retention on new activity, subject to FIX-19 approval. Retention of
standard aggregate reports differs from user/event-level retention.
Confirm these settings against the actual property and tags before activation.
See https://developers.google.com/tag-platform/security/guides/customize-cookies
and https://support.google.com/analytics/answer/7667196.

The decision proposal is in analytics-policy-proposal.md; it is not
approved customer-facing legal text.

## Review the real export

Use [offline GTM export review](gtm-export-review.md) on the complete
unpublished workspace export. Its checks supplement, not replace, manual
native-template/permissions/destination review and Google UAT. Do not
publish based solely on a successful structural comparison.

## Isolated test workspace

Use the same reviewed recipe for a separately created test-only web container
and GA4 stream. The explicit test switch never changes the website runtime.

    node deploy/analytics/generate-gtm-plan.mjs G-TESTMEASUREMENT --test-container GTM-TESTCONTAINER > wefix-test-plan.json
    node deploy/analytics/audit-gtm-workspace.mjs wefix-test-export.json G-TESTMEASUREMENT --test-container GTM-TESTCONTAINER

Replace both example IDs. Verify the test measurement belongs to a separate
test property and all linked destinations are non-production. The tools reject
both known production GTM IDs in test mode; they cannot infer ownership of an
arbitrary GA measurement ID. The audit must match the explicitly chosen
container, and a test export is not production evidence. Production uses the
original commands without --test-container. No publication or deployment is
performed by either command.
