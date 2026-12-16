// Only the two implemented landing interactions belong in this API.
// No automatic collection, storage, network calls or replay of pre-consent
// events. Native photo/auth/billing events require a separately reviewed sink.
export const landingInteractionEvents=Object.freeze(["photo_tool_open_requested","waitlist_joined"]);
const allowed=new Set(landingInteractionEvents);
export function createAnalytics({target,hasConsent,isActive}) {
  return Object.freeze({
    track(event) {
      if(!allowed.has(event))return false;
      try{
        if(!isActive()||!hasConsent()||!Array.isArray(target.dataLayer))return false;
        // Never forward caller-supplied parameters or identifiers.
        target.dataLayer.push({event});
        return true;
      }catch{
        // A missing/failing optional analytics runtime must not break the
        // customer's underlying interaction (including successful waitlist).
        return false;
      }
    }
  });
}
