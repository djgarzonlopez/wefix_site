import test from "node:test";
import assert from "node:assert/strict";
import {analyticsConfig,containerId,analyticsPolicyApproved,productionContainer,productionContainerId,analyticsPage} from "../server/analytics.mjs";
import {createAnalytics,landingInteractionEvents} from "../js/analytics.js";
import {buildPlan} from "../deploy/analytics/gtm-plan.mjs";
test("policy blocks configured production container",()=>{
  assert.equal(analyticsPolicyApproved,false);
  assert.deepEqual(analyticsConfig({production:true,id:"GTM-KP4VPD6Z"}),{containerId:""});
});
test("approved configuration is restricted to public landing without query",()=>{
  const base={approved:true,production:true,id:"GTM-KP4VPD6Z"};
  assert.equal(analyticsConfig(base).containerId,base.id);
  for(const options of [{path:"/help/conversations"},{path:"/app"},{search:"?email=private"},{production:false},{id:"GTM-X<script>"}])
    assert.equal(analyticsConfig({...base,...options}).containerId,"");
  assert.equal(containerId("GTM-ABC123\n"),"");
});
test("events require active tracking and consent and accept no personal payload",()=>{
  const target={dataLayer:[]};let consent=false,active=false;
  const analytics=createAnalytics({target,hasConsent:()=>consent,isActive:()=>active});
  assert.equal(analytics.track("waitlist_joined"),false);
  active=true;assert.equal(analytics.track("waitlist_joined"),false);
  consent=true;assert.equal(analytics.track("waitlist_joined",{email:"private"}),true);
  assert.equal(analytics.track("purchase"),false);
  assert.equal(analytics.track("arbitrary"),false);
  consent=false;assert.equal(analytics.track("login"),false);
  assert.deepEqual(target.dataLayer,[{event:"waitlist_joined"}]);
});

test("runtime refuses other products and unreviewed valid-looking GTM containers",()=>{
  assert.equal(productionContainer,"GTM-KP4VPD6Z");
  assert.equal(productionContainerId(productionContainer),productionContainer);
  for(const id of ["","GTM-583CV4N8","GTM-OTHER123","GTM-ABC123\n",null]){
    assert.equal(productionContainerId(id),"");
  }
  const old=process.env.GTM_CONTAINER_ID;
  try {
    for(const id of ["GTM-583CV4N8","GTM-OTHER123","",productionContainer]){
      process.env.GTM_CONTAINER_ID=id;
      const expected=id===productionContainer?productionContainer:"";
      assert.equal(analyticsConfig({approved:true,production:true}).containerId,expected);
      const page=analyticsPage({approved:true,production:true,path:"/privacy.html"});
      assert.equal(page.preferences,Boolean(expected));
      assert.equal(page.load,false);
    }
  } finally {
    if(old===undefined)delete process.env.GTM_CONTAINER_ID;
    else process.env.GTM_CONTAINER_ID=old;
  }
});

test("landing API exactly matches the reviewed interaction tags, not future funnel events",()=>{
  const mapped=buildPlan("G-ABC1234567").triggers.map(t=>t.customEventFilter[0].parameter[1].value).filter(e=>e!=="wefix_page_view");
  assert.deepEqual([...landingInteractionEvents].sort(),mapped.sort());
  const target={dataLayer:[]};
  const analytics=createAnalytics({target,hasConsent:()=>true,isActive:()=>true});
  for(const name of ["page_view","wefix_page_view","sign_up","login","upload_started","upload_completed","upload_failed","processing_started","processing_completed","processing_failed","begin_checkout","purchase","photo_downloaded","wefix_consent_withdrawn"]){
    assert.equal(analytics.track(name),false,name);
  }
  assert.deepEqual(target.dataLayer,[]);
  for(const event of landingInteractionEvents)assert.equal(analytics.track(event,{id:"never forward"}),true);
  assert.deepEqual(target.dataLayer,landingInteractionEvents.map(event=>({event})));
});
test("analytics failures do not interrupt customer interactions or queue retries",()=>{
  const target={dataLayer:[]};
  target.dataLayer.push=()=>{throw new Error("third-party failure")};
  const analytics=createAnalytics({target,hasConsent:()=>true,isActive:()=>true});
  assert.equal(analytics.track("waitlist_joined"),false);
  target.dataLayer=[];
  assert.deepEqual(target.dataLayer,[]);
  const broken=createAnalytics({target,hasConsent:()=>{throw new Error("storage blocked")},isActive:()=>true});
  assert.equal(broken.track("photo_tool_open_requested"),false);
  assert.deepEqual(target.dataLayer,[]);
});
