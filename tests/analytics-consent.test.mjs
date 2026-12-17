import test from "node:test";
import assert from "node:assert/strict";
import {analyticsPage,analyticsCsp,renderAnalytics,consentChoice,websiteCsp} from "../server/analytics.mjs";
import {readPreference,preferenceCookie,preferenceName,consentState,cleanLanding,startContainer,clearAnalyticsCookies,browserPreference} from "../js/analytics-consent.js";
const id="GTM-KP4VPD6Z", opts={approved:true,production:true,id};
const accept=preferenceName+"=accepted",reject=preferenceName+"=rejected";
test("policy and route gate preserve disabled HTML and strict CSP",()=>{
  const html="<body>unchanged</body>";
  for(const options of [{...opts,approved:false},{...opts,production:false},{...opts,path:"/help/conversations"},{...opts,path:"/billing/checkout"},{...opts,search:"?x=1"},{...opts,id:""}]){
    const page=analyticsPage(options,accept);
    assert.equal(renderAnalytics(html,page),html);
    assert.deepEqual(analyticsCsp(page),{script:"",image:"",connect:""});
  }
});
test("preference parsing fails closed and matches browser",()=>{
  for(const [header,expected] of [["",""],[accept,"accepted"],[reject,"rejected"],[accept+"; "+reject,""],[preferenceName+"=other",""],["other=1; "+accept,"accepted"]]){
    assert.equal(consentChoice(header),expected);
    assert.equal(readPreference(header),expected);
  }
  assert.match(preferenceCookie("accepted"),/Max-Age=15552000; Secure; SameSite=Lax$/);
  assert.throws(()=>preferenceCookie("unknown"));
});
test("only accepted preference expands CSP; controls appear on eligible landing",()=>{
  for(const cookie of ["",reject,accept]){
    const page=analyticsPage(opts,cookie);
    const markup=renderAnalytics("<body>test</body>",page);
    assert.match(markup,/Cookie settings/);
    assert.match(markup,/Accept analytics/);
    assert.match(markup,/Reject analytics/);
    assert.equal(page.load,cookie===accept);
    assert.equal(Boolean(analyticsCsp(page).script),cookie===accept);
    assert(!markup.includes("googletagmanager.com"));
  }
});
function fixture(cookie=accept,url="https://wefix.pics/"){
  const scripts=[];const doc={cookie,head:{append:s=>scripts.push(s)},createElement:()=>({}),getElementById:id=>scripts.find(s=>s.id===id)};
  const win={location:new URL(url)};
  return {doc,win,scripts};
}
test("loader does not make requests until approved response and explicit consent",()=>{
  for(const [cookie,url,load] of [["","https://wefix.pics/",true],[reject,"https://wefix.pics/",true],[accept,"https://wefix.pics/",false],[accept,"https://wefix.pics/?email=private",true],[accept,"https://wefix.pics/#private",true],[accept,"http://wefix.pics/",true],[accept,"https://wefix.pics/help",true],[accept,"https://evil.example/",true]]){
    const f=fixture(cookie,url);assert.equal(startContainer({...f,id,load}),false);assert.equal(f.scripts.length,0);assert.equal(f.win.dataLayer,undefined);
  }
});
test("loader initializes consent before GTM and only once",()=>{
  const f=fixture();
  assert(cleanLanding(f.win.location));
  assert.equal(startContainer({...f,id,load:true}),true);
  assert.equal(startContainer({...f,id,load:true}),false);
  assert.equal(f.scripts.length,1);
  assert.equal(f.scripts[0].src,"https://www.googletagmanager.com/gtm.js?id="+id);
  assert.deepEqual(Array.from(f.win.dataLayer[0]),["consent","default",consentState(false)]);
  assert.equal(f.win.dataLayer[1].event,"gtm.js");
  assert.equal(f.win.dataLayer.length,3);
  assert.deepEqual(f.win.dataLayer[2],{event:"wefix_page_view",page_location:"https://wefix.pics/",page_referrer:""});
});
test("withdrawal deletes only known GA cookie names",()=>{
  const writes=[];const doc={get cookie(){return "_ga=1; _ga_ABC=2; auth=3; "+accept},set cookie(v){writes.push(v)}};
  clearAnalyticsCookies(doc);assert.equal(writes.length,4);assert(writes.every(v=>/^_ga(?:_ABC)?=; Max-Age=0;/.test(v)));
});

test("privacy settings never expand CSP, even with accepted consent",()=>{
  for(const cookie of ["",accept,reject]){
    const page=analyticsPage({...opts,path:"/privacy.html"},cookie);
    assert.equal(page.preferences,true);
    assert.equal(page.containerId,"");
    assert.equal(page.load,false);
    assert.match(renderAnalytics("<body>policy</body>",page),/Cookie settings/);
    assert(!websiteCsp("/privacy.html",page).includes("google"));
  }
  const denied=analyticsPage({...opts,approved:false,path:"/privacy.html"},accept);
  assert.equal(denied.preferences,false);
  assert.equal(renderAnalytics("<body>policy</body>",denied),"<body>policy</body>");
});

test("public section anchors are safe; arbitrary fragments and queries are not",()=>{
  for(const anchor of ["","#main","#top","#what","#examples","#how","#pricing","#waitlist","#faq"]){
    const f=fixture(accept,"https://wefix.pics/"+anchor);
    assert.equal(cleanLanding(f.win.location),true);
    assert.equal(startContainer({...f,id,load:true}),true);
    assert.deepEqual(f.win.dataLayer.find(x=>x.event==="wefix_page_view"),{event:"wefix_page_view",page_location:"https://wefix.pics/",page_referrer:""});
  }
  for(const url of ["https://wefix.pics/#waitlist?private","https://wefix.pics/#%77aitlist","https://wefix.pics/#private","https://wefix.pics/?x=1#waitlist"])assert.equal(cleanLanding(new URL(url)),false);
});
test("blocked cookie reads and writes fail closed without throwing",()=>{
  const unreadable={get cookie(){throw new Error("blocked")}};
  assert.equal(browserPreference(unreadable),"");
  assert.equal(clearAnalyticsCookies(unreadable),false);
  const readonly={get cookie(){return "_ga=1; "+accept},set cookie(v){throw new Error("blocked")}};
  assert.equal(clearAnalyticsCookies(readonly),false);
  const f=fixture();
  Object.defineProperty(f.doc,"cookie",{get(){throw new Error("blocked")}});
  assert.equal(startContainer({...f,id,load:true}),false);
  assert.equal(f.scripts.length,0);
});

test("cookie policy is a preference-only surface behind the same policy gate",()=>{
  for(const cookie of ["",accept,reject]){
    const page=analyticsPage({...opts,path:"/cookies.html"},cookie);
    assert.equal(page.preferences,true);
    assert.equal(page.containerId,"");
    assert.equal(page.load,false);
    assert.match(renderAnalytics("<body>policy</body>",page),/Cookie settings/);
    assert(!websiteCsp("/cookies.html",page).includes("google"));
  }
  for(const overrides of [{approved:false},{production:false},{id:""},{search:"?x=1"}]){
    const page=analyticsPage({...opts,path:"/cookies.html",...overrides},accept);
    assert.equal(page.preferences,false);
    assert.equal(renderAnalytics("<body>policy</body>",page),"<body>policy</body>");
  }
});
