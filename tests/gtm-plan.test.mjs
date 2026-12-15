import test from "node:test";
import assert from "node:assert/strict";
import {buildPlan,expectedContainer} from "../deploy/analytics/gtm-plan.mjs";
test("rejects absent, placeholder and injected measurement IDs",()=>{
  for(const id of [undefined,"","G-XXXXXXXXXX","GTM-KP4VPD6Z","G-ABC123\n","G-ABC123<script>"])assert.throws(()=>buildPlan(id));
});
test("isolated landing recipe has exactly two consent-gated native tags",()=>{
  const plan=buildPlan("G-ABC1234567");
  assert.equal(plan.containerPublicId,expectedContainer);
  assert.deepEqual(plan.tags.map(t=>t.type),["googtag","gaawe"]);
  for(const tag of plan.tags)assert.deepEqual(tag.consentSettings,{consentStatus:"needed",consentType:{type:"list",list:[{type:"template",value:"analytics_storage"}]}});
  assert.equal(plan.triggers.length,1);
  assert.equal(plan.triggers[0].customEventFilter[0].parameter[1].value,"wefix_page_view");
  assert.equal(plan.wiring.stopOnSetupFailure,true);
  assert(!JSON.stringify(plan.tags).includes("purchase"));
  const config=plan.tags[0].parameter.find(p=>p.key==="configSettingsTable").list;
  assert.equal(config.find(x=>x.map[0].value==="send_page_view").map[1].value,"false");
  assert.equal(plan.tags[1].parameter.find(p=>p.key==="eventName").value,"page_view");
});
