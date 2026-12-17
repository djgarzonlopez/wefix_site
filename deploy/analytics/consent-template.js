// Paste into the GTM custom TAG template Code tab, not a Custom HTML tag.
// Sandboxed JavaScript: no browser globals, network, cookie writes or logging.
const getCookieValues = require('getCookieValues');
const setDefaultConsentState = require('setDefaultConsentState');
const updateConsentState = require('updateConsentState');

const denied = {
  analytics_storage: 'denied',
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied'
};

if (data.mode === 'initialize') {
  setDefaultConsentState(denied);
  // Read the literal value, not a decoded equivalent. Ambiguity is denial.
  const values = getCookieValues('__Host-wefix_analytics_v1', false);
  updateConsentState({
    analytics_storage: values && values.length === 1 && values[0] === 'accepted' ? 'granted' : 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied'
  });
} else {
  // Withdrawal and unknown modes never read a possibly stale consent cookie.
  updateConsentState(denied);
}
data.gtmOnSuccess();
