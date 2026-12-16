// FIX-55: basic consent mode. No Google code until a valid persisted opt-in.
// The first-party preference is versioned, host-only and contains no identity.
import {createAnalytics} from "./analytics.js";
import {bindLandingAnalytics} from "./landing-analytics.js";
export const preferenceName="__Host-wefix_analytics_v1";
export const preferenceSeconds=180*24*60*60;
export function readPreference(header="") {
  const matches=String(header).split(";").map(v=>v.trim()).filter(v=>v.startsWith(preferenceName+"="));
  if(matches.length!==1)return "";
  const value=matches[0].slice(preferenceName.length+1);
  return ["accepted","rejected"].includes(value)?value:"";
}
export function preferenceCookie(choice) {
  if(!["accepted","rejected"].includes(choice))throw new Error("Invalid consent choice");
  return preferenceName+"="+choice+"; Path=/; Max-Age="+preferenceSeconds+"; Secure; SameSite=Lax";
}
export function cleanLanding(location) {
  return location.protocol==="https:"&&location.hostname==="wefix.pics"&&
    ["","443"].includes(location.port)&&["/","/index.html"].includes(location.pathname)&&
    !location.search&&!location.hash;
}
export function consentState(accepted) {
  return {analytics_storage:accepted?"granted":"denied",ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"};
}
export function startContainer({win,doc,id,load}) {
  if(!load||!/^GTM-[A-Z0-9]{4,20}$/.test(id)||!cleanLanding(win.location)||
      readPreference(doc.cookie)!=="accepted"||doc.getElementById("wefix-gtm"))return false;
  win.dataLayer=win.dataLayer||[];
  function gtag(){win.dataLayer.push(arguments);}
  gtag("consent","default",consentState(false));
  // Only the reviewed native GTM Consent Initialization tag can grant\n  // analytics_storage from the current cookie; never queue a stale grant.
  win.dataLayer.push({"gtm.start":Date.now(),event:"gtm.js"});
  // Configure GTM to use these explicit values, not the browser URL/referrer.
  win.dataLayer.push({event:"wefix_page_view",page_location:"https://wefix.pics/",page_referrer:""});
  const script=doc.createElement("script");
  script.id="wefix-gtm";script.async=true;script.referrerPolicy="no-referrer";
  script.src="https://www.googletagmanager.com/gtm.js?id="+id;
  doc.head.append(script);
  return true;
}
export function clearAnalyticsCookies(doc) {
  for(const entry of doc.cookie.split(";")){
    const key=entry.trim().split("=")[0];
    if(!/^_ga(?:_[A-Za-z0-9]+)?$/.test(key))continue;
    doc.cookie=key+"=; Max-Age=0; Path=/; Secure; SameSite=Lax";
    doc.cookie=key+"=; Max-Age=0; Path=/; Domain=wefix.pics; Secure; SameSite=Lax";
  }
}
export function init(win,doc) {
  const panel=doc.getElementById("analytics-consent");
  if(!panel)return;
  const settings=panel.querySelector(".analytics-settings"),options=panel.querySelector("#analytics-options");
  const status=panel.querySelector("[data-consent-status]");
  const show=visible=>{options.hidden=!visible;settings.setAttribute("aria-expanded",String(visible));};
  const initial=readPreference(doc.cookie);
  show(!initial);
  let active=startContainer({win,doc,id:panel.dataset.container,load:panel.dataset.load==="yes"});
  const analytics=createAnalytics({target:win,hasConsent:()=>readPreference(doc.cookie)==="accepted",isActive:()=>active&&cleanLanding(win.location)});
  // Only exposes the allowlisted event interface, no arbitrary dataLayer payload.
  win.wefixAnalytics=analytics;
  bindLandingAnalytics(doc,analytics);
  settings.addEventListener("click",()=>show(options.hidden));
  const stop=()=>{
    if(active){
      active=false;
      // The reload removes the Google runtime and restores the restrictive CSP.
      // No new application events are permitted while the document unloads.
      function gtag(){win.dataLayer.push(arguments);}
      gtag("consent","update",consentState(false));
      win.dataLayer.push({event:"wefix_consent_withdrawn"});
    }
    clearAnalyticsCookies(doc);
  };
  const reconcile=()=>{
    const choice=readPreference(doc.cookie);
    if(choice!==initial){
      if(choice!=="accepted")stop();
      win.location.reload();
    }
  };
  // Cross-tab changes are reconciled on focus/visibility; broadcast is best effort.
  let channel;
  try{channel=new win.BroadcastChannel("wefix-analytics-v1");channel.onmessage=reconcile;}catch{}
  win.addEventListener("focus",reconcile);
  doc.addEventListener("visibilitychange",()=>{if(!doc.hidden)reconcile();});
  win.addEventListener("pageshow",reconcile);
  // Detect cookie expiry/removal in a long-lived active document, too.
  if(active)win.setInterval(reconcile,5000);
  for(const button of panel.querySelectorAll("[data-choice]")){
    button.addEventListener("click",()=>{
      const choice=button.dataset.choice;
      // Stop immediately on withdrawal; if saving fails, try deleting the
      // previous grant rather than leaving an accepted cookie untouched.
      if(choice==="rejected")stop();
      doc.cookie=preferenceCookie(choice);
      if(choice==="rejected"&&readPreference(doc.cookie)!=="rejected"){
        doc.cookie=preferenceName+"=; Path=/; Max-Age=0; Secure; SameSite=Lax";
      }
      const saved=readPreference(doc.cookie);
      if(saved!==choice){
        status.textContent="Your preference could not be saved. Analytics is stopped on this page. Please check your browser's cookie settings.";
        if(active)stop();
        if(saved!==initial)channel?.postMessage("changed");
        // If a former grant was successfully removed, reload under denied
        // CSP. If storage remains blocked, do not reload into an old grant.
        if(choice==="rejected"&&saved!=="accepted"&&initial==="accepted")win.location.reload();
        return;
      }
      channel?.postMessage("changed");
      if(choice!==initial||(!active&&choice==="accepted"&&cleanLanding(win.location)))win.location.reload();
      else show(false);
    });
  }
}
if(typeof window!=="undefined"&&typeof document!=="undefined")init(window,document);
