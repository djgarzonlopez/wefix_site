import test from "node:test";
import assert from "node:assert/strict";
import {buildPlan,expectedContainer} from "../deploy/analytics/gtm-plan.mjs";
test("rejects absent, placeholder and injected measurement IDs",()=>{
  for(const id of [undefined,"","G-XXXXXXXXXX","GTM-KP4VPD6Z","G-ABC123\n","G-ABC123<script>"])assert.throws(()=>buildPlan(id));
});
test("isolated landing recipe has three exact event mappings and four consent-gated native tags",()=>{
  const plan=buildPlan("G-ABC1234567");
  assert.equal(plan.containerPublicId,expectedContainer);
  assert.deepEqual(plan.tags.map(t=>t.type),["googtag","gaawe","gaawe","gaawe"]);
  for(const tag of plan.tags)assert.deepEqual(tag.consentSettings,{consentStatus:"needed",consentType:{type:"list",list:[{type:"template",value:"analytics_storage"}]}});
  assert.deepEqual(plan.triggers.map(t=>t.customEventFilter[0].parameter[1].value),["wefix_page_view","photo_tool_open_requested","waitlist_joined"]);
  assert.deepEqual(plan.tags.slice(1).map(t=>t.parameter.find(p=>p.key==="eventName").value),["page_view","photo_tool_open_requested","waitlist_joined"]);
  assert.equal(plan.wiring.length,3);
  for(const [i,w] of plan.wiring.entries()){
    assert.equal(w.trigger,plan.triggers[i].name);
    assert.equal(w.tag,plan.tags[i+1].name);
    assert.equal(w.setupTag,plan.tags[0].name);
    assert.equal(w.stopOnSetupFailure,true);
  }
  assert(!JSON.stringify(plan.tags).includes("purchase"));
  const config=plan.tags[0].parameter.find(p=>p.key==="configSettingsTable").list;
  assert.equal(config.find(x=>x.map[0].value==="send_page_view").map[1].value,"false");
  assert.equal(plan.tags[1].parameter.find(p=>p.key==="eventName").value,"page_view");
});

test("recipe includes native consent initialization and withdrawal, not measurement triggers",()=>{
  const plan=buildPlan("G-ABC1234567");
  assert.deepEqual(plan.consentTemplate.instances.map(x=>[x.mode,x.trigger,x.additionalConsent]),[
    ["initialize","Consent Initialization - All Pages","none"],
    ["withdraw","wefix_consent_withdrawn","none"]
  ]);
  assert.deepEqual(plan.consentTemplate.permissions.get_cookies,["__Host-wefix_analytics_v1"]);
  assert.deepEqual(plan.consentTemplate.permissions.access_consent.write,["analytics_storage","ad_storage","ad_user_data","ad_personalization"]);
  assert(!plan.triggers.some(x=>x.customEventFilter[0].parameter[1].value==="wefix_consent_withdrawn"));
});

test("proposed short-lived non-renewing cookies and GA retention need FIX-19 approval",()=>{
  const plan=buildPlan("G-ABC1234567");
  const config=plan.tags[0].parameter.find(p=>p.key==="configSettingsTable").list;
  const settings=Object.fromEntries(config.map(p=>[p.map[0].value,p.map[1].value]));
  assert.equal(settings.cookie_domain,"none");
  assert.equal(settings.cookie_expires,"15552000");
  assert.equal(settings.cookie_update,"false");
  assert.equal(plan.proposedPrivacySettings.requiresFix19Approval,true);
  assert.equal(plan.proposedPrivacySettings.eventDataRetentionMonths,2);
  assert.equal(plan.proposedPrivacySettings.resetUserDataOnNewActivity,false);
});

test("test recipe requires an explicit distinct container and preserves all tag controls",()=>{
  const id="G-TEST123456",container="GTM-TEST1234";
  const prod=buildPlan(id),testPlan=buildPlan(id,{testContainer:container});
  assert.equal(prod.destinationScope,"production");
  assert.equal(testPlan.destinationScope,"isolated-test");
  assert.equal(testPlan.containerPublicId,container);
  assert.deepEqual(testPlan.tags,prod.tags);
  assert.deepEqual(testPlan.consentTemplate,prod.consentTemplate);
  for(const testContainer of ["",null,undefined,"GTM-KP4VPD6Z","GTM-583CV4N8","bad"])assert.throws(()=>buildPlan(id,{testContainer}));
  assert.throws(()=>buildPlan(id,{containerPublicId:container}));
});
