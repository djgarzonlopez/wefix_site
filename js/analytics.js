// Product event contract. No automatic collection, storage, network calls or
// replay of pre-consent events. Activation belongs to the reviewed consent UI.
const allowed = new Set(["photo_tool_open_requested","waitlist_joined","sign_up","login","upload_started","upload_completed","upload_failed",
  "processing_started","processing_completed","processing_failed","begin_checkout","photo_downloaded"]);
export function createAnalytics({target, hasConsent, isActive}) {
  return Object.freeze({
    track(event) {
      if (!allowed.has(event) || !isActive() || !hasConsent()) return false;
      if (!Array.isArray(target.dataLayer)) return false;
      // Do not accept arbitrary parameters, user IDs, filenames or error text.
      target.dataLayer.push({event});
      return true;
    }
  });
}
