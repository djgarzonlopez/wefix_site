import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {sandboxCredits} from "../server/sandbox-credit-ledger.mjs";
const config={mode:"test",account:"acct_example"};
const p={id:"f83dd588-19e4-443f-8ab3-023a25fe1812",stripe_mode:"test",stripe_account:config.account,user_id:"synthetic",subject:"synthetic-subject",credits:100,attempts:1};
test("synthetic credits use persisted scoped paid purchase and unique receipt",async()=>{
  let calls=0;
  const pool={query:async(sql,args)=>{
    calls++;
    assert.match(sql,/stripe_mode='test'/);
    assert.match(sql,/state='paid'/);
    assert.match(sql,/attempts=\$6/);
    assert.match(sql,/ON CONFLICT\(purchase_id\)/);
    assert.deepEqual(args,[p.id,config.account,p.user_id,p.subject,p.credits,p.attempts]);
    return {rowCount:1,rows:[{purchase_id:p.id,credits:p.credits}]};
  }};
  const allocate=sandboxCredits(pool,config);
  assert.equal(await allocate(p),"granted");
  assert.equal(await allocate(p),"granted");
  await assert.rejects(allocate({...p,stripe_mode:"live"}));
  await assert.rejects(allocate({...p,stripe_account:"acct_other"}));
  assert.equal(calls,2);
  assert.throws(()=>sandboxCredits(pool,{...config,mode:"live"}));
});
test("missing or stale paid purchase cannot generate a receipt",async()=>{
  const allocate=sandboxCredits({query:async()=>({rowCount:0,rows:[]})},config);
  await assert.rejects(allocate(p));
});
test("sandbox candidate does not import remote grant or processing transport",()=>{
  const source=readFileSync(new URL("../server/billing-preview.mjs",import.meta.url),"utf8");
  const candidate=source.split("export function billingCandidate")[1].split("export function websiteBilling")[0];
  assert.doesNotMatch(candidate,/allocateCredits\(|engine\(/);
  assert.match(source,/sandboxCredits\(pool,config\)/);
});
