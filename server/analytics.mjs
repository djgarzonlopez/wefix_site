// FIX-55: infrastructure only until FIX-19 is approved in a reviewed change.
export const analyticsPolicyApproved = false;
export function containerId(value = process.env.GTM_CONTAINER_ID) {
  return typeof value === "string" && /^GTM-[A-Z0-9]{4,20}$/.test(value) ? value : "";
}
// Explicitly allow only the production landing page. Never expose support,
// auth, billing, photo IDs or URL query parameters to a tag container.
export function analyticsConfig({approved=analyticsPolicyApproved, production=false, path="/", search="", id=containerId()}={}) {
  const valid=containerId(id);
  return Object.freeze({containerId: approved && production && !search && ["/","/index.html"].includes(path) ? valid : ""});
}
