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
6. Implement a reviewed native GTM consent template using getCookieValues
   and setDefaultConsentState/updateConsentState on Consent Initialization.
   Grant analytics only when exactly one __Host-wefix_analytics_v1 cookie
   equals accepted; otherwise deny. All three advertising consent types
   remain denied. Grant the template only cookie-read and consent permissions.
   Never use Custom HTML or queued gtag calls as the GTM consent initializer.
   See https://developers.google.com/tag-platform/security/guides/consent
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
