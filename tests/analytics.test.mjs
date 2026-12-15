import test from "node:test";
import assert from "node:assert/strict";
import {analyticsConfig,containerId,analyticsPolicyApproved} from "../server/analytics.mjs";
import {createAnalytics} from "../js/analytics.js";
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
  assert.equal(analytics.track("upload_completed"),false);
  active=true;assert.equal(analytics.track("upload_completed"),false);
  consent=true;assert.equal(analytics.track("upload_completed",{email:"private"}),true);
  assert.equal(analytics.track("purchase"),false);
  assert.equal(analytics.track("arbitrary"),false);
  consent=false;assert.equal(analytics.track("login"),false);
  assert.deepEqual(target.dataLayer,[{event:"upload_completed"}]);
});
