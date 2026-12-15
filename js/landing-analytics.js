// Only loaded by the policy-gated consent module. No collection or storage here.
export function bindLandingAnalytics(doc,analytics) {
  function onClick(event) {
    if(!event.isTrusted||event.defaultPrevented||event.button!==0)return;
    const link=event.target?.closest?.("a[data-app-link]");
    if(!link)return;
    // Do not inspect or transmit arbitrary link URLs or DOM text.
    if(link.getAttribute("href")!=="https://djgl.lol/wefix")return;
    analytics.track("photo_tool_open_requested");
  }
  function onWaitlist(event) {
    if(event.target!==doc)return;
    analytics.track("waitlist_joined");
  }
  doc.addEventListener("click",onClick);
  doc.addEventListener("wefix:waitlist-joined",onWaitlist);
  return ()=>{
    doc.removeEventListener("click",onClick);
    doc.removeEventListener("wefix:waitlist-joined",onWaitlist);
  };
}
