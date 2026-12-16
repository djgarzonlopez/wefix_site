import test from "node:test";
import assert from "node:assert/strict";
import {TEST_ACCOUNT,inspectQueues,inspectEvent,validEventReference} from "../server/billing-operations.mjs";

const config={mode:"test",account:TEST_ACCOUNT};
const date="2026-12-16T00:00:00.000Z",id="f83dd588-19e4-443f-8ab3-023a25fe1812",eventId="evt_fixture";
const queueRow={observed_at:date,purchase_counts:{pending:3,paid:1,fulfilled:8,review:1},aged_unbound:1,risk_due:2,
  open_samples:[{id,state:"pending",binding:"unbound",since:date,attempts:5,next_attempt:date,secret:"DO_NOT_RETURN"}],
  inbox_pending:2,inbox_processed:8,inbox_due:1,inbox_oldest:date,
  inbox_samples:[{event_type:"checkout.session.completed",received_at:date,next_attempt_at:date,attempts:2,object_id:"cs_test_PRIVATE"}]};
const eventRow={event_type:"charge.dispute.created",received_at:date,next_attempt_at:date,attempts:3,processed_at:date,purchase_id:id,purchase_state:"review",risk_recorded:true,observed_at:date,payment_intent:"pi_PRIVATE"};
function pool(rows,expected){
  return {query:async(sql,args)=>{
    assert.match(sql,/^\s*(WITH scoped|SELECT e\.event_type)/);
    assert.deepEqual(args,expected);
    return {rows};
  }};
}
test("queue report is bounded, scoped and omits provider references",async()=>{
  const report=await inspectQueues(pool([queueRow],[TEST_ACCOUNT]),config);
  assert.deepEqual(report.purchaseCounts,{pending:3,paid:1,fulfilled:8,review:1,expired:0});
  assert.equal(report.agedUnboundPurchases,1);assert.equal(report.riskChecksDue,2);
  assert.deepEqual(report.oldestUnresolvedPurchases,[{purchaseId:id,state:"pending",binding:"unbound",since:date,attempts:5,nextAttemptAt:date}]);
  assert.deepEqual(report.inbox,{pending:2,processed:8,due:1,oldestPendingAt:date,oldestPendingEvents:[{eventType:"checkout.session.completed",receivedAt:date,nextAttemptAt:date,attempts:2}]});
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE|DO_NOT_RETURN/);
});
test("empty queues report zero counts without inventing timestamps",async()=>{
  const empty={...queueRow,purchase_counts:{},aged_unbound:0,risk_due:0,open_samples:[],inbox_pending:0,inbox_processed:0,inbox_due:0,inbox_oldest:null,inbox_samples:[]};
  const report=await inspectQueues(pool([empty],[TEST_ACCOUNT]),config);
  assert.equal(report.inbox.oldestPendingAt,null);assert.deepEqual(report.oldestUnresolvedPurchases,[]);
  assert.deepEqual(report.purchaseCounts,{pending:0,paid:0,fulfilled:0,review:0,expired:0});
});
test("event evidence distinguishes absent, pending and completed reconciliation",async()=>{
  assert.deepEqual(await inspectEvent(pool([],[TEST_ACCOUNT,eventId]),config,eventId),{mode:"test",account:TEST_ACCOUNT,admitted:false,processed:false});
  const pending=await inspectEvent(pool([{...eventRow,processed_at:null,purchase_id:null,purchase_state:null,risk_recorded:false}],[TEST_ACCOUNT,eventId]),config,eventId);
  assert.equal(pending.admitted,true);assert.equal(pending.processed,false);assert.equal(pending.purchase,null);assert.equal(pending.nextAttemptAt,date);
  const completed=await inspectEvent(pool([eventRow],[TEST_ACCOUNT,eventId]),config,eventId);
  assert.equal(completed.processed,true);assert.deepEqual(completed.purchase,{id,state:"review"});assert.equal(completed.riskRecorded,true);
  assert.equal(completed.nextAttemptAt,null);assert.doesNotMatch(JSON.stringify(completed),/pi_PRIVATE|evt_fixture/);
});
test("invalid inputs, foreign scope and malformed evidence fail closed",async()=>{
  const noQuery={query:async()=>assert.fail("invalid inputs must not query")};
  for(const other of [{mode:"live",account:TEST_ACCOUNT},{mode:"test",account:"acct_other"}]){
    await assert.rejects(inspectQueues(noQuery,other));
    await assert.rejects(inspectEvent(noQuery,other,eventId));
  }
  for(const invalid of ["evt_fixture\n","evt_"+"a".repeat(256),["evt_fixture"],"cs_test_fixture"]){
    assert.equal(validEventReference(invalid),false);
    await assert.rejects(inspectEvent(noQuery,config,invalid));
  }
  for(const invalid of [{...queueRow,aged_unbound:-1},{...queueRow,open_samples:Array(11).fill(queueRow.open_samples[0])},{...queueRow,purchase_counts:{unknown:2}},{...queueRow,inbox_oldest:"bad"}]){
    await assert.rejects(inspectQueues(pool([invalid],[TEST_ACCOUNT]),config));
  }
  await assert.rejects(inspectEvent(pool([eventRow,eventRow],[TEST_ACCOUNT,eventId]),config,eventId));
});
