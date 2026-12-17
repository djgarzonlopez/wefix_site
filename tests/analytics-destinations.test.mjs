import test from "node:test";
import assert from "node:assert/strict";
import {parseDestinationArgs,planDestination,testDestination} from "../deploy/analytics/destinations.mjs";
import {analyticsConfig,productionContainerId} from "../server/analytics.mjs";
const measurement="G-TEST123456",container="GTM-TEST1234";
test("all offline tools use the same test destination validation",()=>{
  assert.deepEqual(parseDestinationArgs([measurement]),{measurement,options:{}});
  assert.deepEqual(parseDestinationArgs([measurement,"--test-container",container]),{measurement,options:{testContainer:container}});
  assert.deepEqual(testDestination(container,measurement),{container,measurement});
  for(const args of [[],[measurement,container],[measurement,"--test-container"],[measurement,"--test-container","GTM-KP4VPD6Z"],[measurement,"--test-container","GTM-583CV4N8"],["G-XXXXXXXXXX","--test-container",container],[measurement,"--other",container]]){
    assert.throws(()=>parseDestinationArgs(args));
  }
});
test("isolated offline selection does not modify the production runtime",()=>{
  const before=process.env.GTM_CONTAINER_ID;
  assert.equal(planDestination(measurement,{testContainer:container}).container,container);
  assert.equal(process.env.GTM_CONTAINER_ID,before);
  assert.equal(productionContainerId(container),"");
  assert.equal(analyticsConfig({production:true}).containerId,"");
});
