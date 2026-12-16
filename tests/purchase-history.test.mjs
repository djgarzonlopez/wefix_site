import test from "node:test";
import assert from "node:assert/strict";
import {purchaseView} from "../js/purchase-history.js";
const purchase={id:"f83dd588-19e4-443f-8ab3-023a25fe1812",amount:500,credits:100,currency:"eur",createdAt:"2026-12-01T00:00:00Z"};
test("receipt eligibility and fulfilment states are distinct",()=>{
  for(const [state,receipt,refresh] of [["pending",false,true],["paid",true,true],["fulfilled",true,false],["expired",false,false],["review",false,true]]){
    const view=purchaseView({...purchase,state});
    assert.equal(view.receipt,receipt);assert.equal(view.refresh,refresh);
    assert.equal(view.label==="Credits added",state==="fulfilled");
  }
  assert.throws(()=>purchaseView({...purchase,state:"unknown"}));
  assert.throws(()=>purchaseView({...purchase,state:"paid",id:"../other"}));
});
test("unsupported currency formatting does not invent a decimal amount",()=>{
  assert.equal(purchaseView({...purchase,state:"paid",currency:"jpy"}).amount,"500 minor units (JPY)");
});

test("test payment history never describes synthetic receipts as spendable credits",()=>{
  const recorded=purchaseView({...purchase,state:"fulfilled"},"test");
  assert.equal(recorded.label,"Test credits recorded");
  assert.match(recorded.detail,/cannot be spent/);
  const paid=purchaseView({...purchase,state:"paid"},"test");
  assert.equal(paid.label,"Test payment received");
  assert.match(paid.detail,/cannot be spent/);
  assert.throws(()=>purchaseView({...purchase,state:"paid"},"unknown"));
});
