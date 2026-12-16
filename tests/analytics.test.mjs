import test from "node:test";
import assert from "node:assert/strict";
import {analyticsConfig,containerId,analyticsPolicyApproved,productionContainer,productionContainerId,analyticsPage} from "../server/analytics.mjs";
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
