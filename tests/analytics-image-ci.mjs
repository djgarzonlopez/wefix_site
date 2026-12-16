// Actual disposable production-image acceptance, not the live public site.
// Consent headers are synthetic and redirects are never followed.
import assert from "node:assert/strict";
const base="http://127.0.0.1:8082";
const preference="__Host-wefix_analytics_v1";
const cookies=[
  ["none",""],
  ["accepted",preference+"=accepted"],
  ["rejected",preference+"=rejected"],
  ["duplicate",preference+"=accepted; "+preference+"=rejected"],
  ["invalid",preference+"=unknown"]
];
const routes=[
  ["/",200],["/index.html",200],["/?fixture=private",200],
  ["/privacy.html",200],["/cookies.html",200],["/terms.html",200],
  ["/acceptable-use.html",200],["/help",200],
  ["/sign-in?next=tickets",200],["/help/conversations",303],
  ["/billing/checkout",303],["/billing/return?session_id=cs_test_fixture",303],
  ["/billing/history",303],["/api/billing/packages",401],
  ["/api/auth/sign-in/social",404],
  ["/app",303],["/api/wefix-media/photo/00000000-0000-0000-0000-000000000000/full",404]
];
let checked=0;
for(const [path,status] of routes){
  for(const [label,cookie] of cookies){
    const context=path+" "+label;
    const response=await fetch(base+path,{
      redirect:"manual",headers:cookie?{Cookie:cookie}:{},
      signal:AbortSignal.timeout(10000)
    });
    assert.equal(response.status,status,context);
    const csp=response.headers.get("content-security-policy")||"";
    assert(csp.includes("default-src 'self'"),"Missing CSP: "+context);
    assert(!/googletagmanager\.com|google-analytics\.com|doubleclick\.net/i.test(csp),"Analytics CSP while policy closed: "+context);
    const setCookies=response.headers.getSetCookie();
    assert(!setCookies.some(header=>/^(?:__Host-wefix_analytics_v1|_ga(?:_[A-Za-z0-9]+)?)=/i.test(header)),"Analytics cookie mutation: "+context);
    const html=await response.text();
    assert(!/id=["'](?:analytics-consent|wefix-gtm)["']|src=["'][^"']*(?:analytics-consent\.js|googletagmanager\.com|google-analytics\.com)|data-container=["']GTM-/i.test(html),"Analytics markup while policy closed: "+context);
    if(path==="/app")assert.equal(response.headers.get("location"),"https://djgl.lol/wefix",context);
    checked++;
  }
}
console.log("WEFIX_DORMANT_ANALYTICS_IMAGE=PASS scenarios="+checked);
