# Offline review of an actual WeFix GTM export

After creating the unpublished FIX-55 workspace, use Tag Manager Admin >
Export Container and select the complete workspace (all entities). Download
the JSON to a private operator workspace, not a public source repository.
Use the actual verified WeFix GA4 web measurement ID.

    node deploy/analytics/audit-gtm-workspace.mjs ./wefix-workspace.json G-REALMEASUREMENTID

The command is local, read-only and makes no network/API calls. It compares
the version-2 export with the reviewed recipe, checks exact event triggers,
the native Google and GA4 tag parameters, consent requirements, setup
sequencing, variables, container identity and the sandboxed consent source.
Extra tags, variables, triggers, templates, destinations and server-side
features are treated as differences. It never executes exported code or
prints raw export data. Exit 1 means differences or an unreadable export;
exit 0 means the implemented recipe comparisons match.

**Neither result authorizes publication.** Google-native parameter names
and default fields can differ from our offline recipe. Investigate actual
export differences; do not strip consent checks or blindly rewrite a live
workspace just to make the comparator pass. Tests use synthetic exports,
not evidence of an actual workspace. The built-in consent-initialization
trigger can be a numeric reference absent from the exported trigger list;
verify its identity and custom-template linkage/permissions in the GTM UI.
Verify all destination routing and GA4 property settings separately, as
an export is not a complete account/linked-destination audit. Complete
the isolated browser/network UAT, FIX-19 decision and activation runbook.

Official schema references:
- https://support.google.com/tagmanager/answer/6106997
- https://developers.google.com/tag-platform/tag-manager/api/reference/rest/v2/accounts.containers.versions
- https://developers.google.com/tag-platform/tag-manager/api/reference/rest/v2/accounts.containers.workspaces.tags
- https://developers.google.com/tag-platform/tag-manager/api/reference/rest/v2/accounts.containers.workspaces.triggers
- https://developers.google.com/tag-platform/tag-manager/api/reference/rest/v2/accounts.containers.workspaces.templates
