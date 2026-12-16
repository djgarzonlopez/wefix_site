import test from "node:test";
import assert from "node:assert/strict";
import {billingWorker} from "../server/billing-worker.mjs";
const config={mode:"test"};
test("worker rejects invalid mode and invalid limits",()=>{
  const service={reconcileWebhookOne:async()=>false,retryOne:async()=>false,reconcilePendingOne:async()=>false,reconcileRiskOne:async()=>false};
  assert.throws(()=>billingWorker({config:{mode:"invalid"},service}));
  assert.throws(()=>billingWorker({config,service,intervalMs:1}));
  assert.throws(()=>billingWorker({config,service,batchSize:51}));
});
test("worker services paid and pending queues without overlap and stops cleanly",async()=>{
  let release,entered;
  const started=new Promise(resolve=>{entered=resolve;});
  const gate=new Promise(resolve=>{release=resolve;});
  const calls=[];
  const worker=billingWorker({config,service:{
    reconcileWebhookOne:async()=>{calls.push("webhook");return false;},
    retryOne:async()=>{calls.push("paid");return true;},
    reconcilePendingOne:async()=>{calls.push("pending");entered();await gate;return true;},reconcileRiskOne:async()=>{calls.push("risk");return false;}
  }});
  worker.start();
  await started;
  assert.throws(()=>worker.start());
  let stopped=false;
  const stopping=worker.stop().then(()=>{stopped=true;});
  await Promise.resolve();
  assert.equal(stopped,false);
  release();await stopping;
  assert.deepEqual(calls,["webhook","paid","pending"]);
});

test("worker reports completed queue iteration even when no work is due",async()=>{
  let resolveCycle;
  const completed=new Promise(resolve=>{resolveCycle=resolve;});
  const events=[];
  const worker=billingWorker({config,service:{reconcileWebhookOne:async()=>false,retryOne:async()=>false,reconcilePendingOne:async()=>false,reconcileRiskOne:async()=>false},
    metrics:{workerStarted:()=>events.push("start"),workerCycle:healthy=>{events.push(healthy);resolveCycle();},workerStopped:()=>events.push("stop")}});
  worker.start();
  try{await completed;assert.deepEqual(events,["start",true]);}
  finally{await worker.stop();}
  assert.deepEqual(events,["start",true,"stop"]);
});
test("worker records failure while still servicing the other queue",async()=>{
  let resolveCycle;
  const completed=new Promise(resolve=>{resolveCycle=resolve;});
  const errors=[],health=[];
  const worker=billingWorker({config,service:{reconcileWebhookOne:async()=>false,retryOne:async()=>{throw Error("database");},reconcilePendingOne:async()=>false,reconcileRiskOne:async()=>false},
    onError:code=>errors.push(code),metrics:{workerStarted(){},workerStopped(){},workerCycle:healthy=>{health.push(healthy);resolveCycle();}}});
  worker.start();
  try{await completed;assert.deepEqual(health,[false]);assert.deepEqual(errors,["credit_fulfilment"]);}
  finally{await worker.stop();}
});

test("worker scans risk even if both payment queues are idle",async()=>{
  let complete;
  const done=new Promise(resolve=>{complete=resolve;});
  let riskCalls=0;
  const worker=billingWorker({config,service:{reconcileWebhookOne:async()=>false,retryOne:async()=>false,reconcilePendingOne:async()=>false,reconcileRiskOne:async()=>{riskCalls++;return false;}},
    metrics:{workerStarted(){},workerStopped(){},workerCycle:healthy=>{assert.equal(healthy,true);complete();}}});
  worker.start();
  try{await done;assert.equal(riskCalls,1);}finally{await worker.stop();}
});

test("worker processes durable webhook work before attempting credit allocation",async()=>{
  let complete;
  const done=new Promise(resolve=>{complete=resolve;});
  const calls=[];
  const worker=billingWorker({config,service:{
    reconcileWebhookOne:async()=>{calls.push("webhook");return false;},
    retryOne:async()=>{calls.push("paid");return false;},
    reconcilePendingOne:async()=>{calls.push("pending");return false;},
    reconcileRiskOne:async()=>{calls.push("risk");return false;}
  },metrics:{workerStarted(){},workerStopped(){},workerCycle:healthy=>{assert.equal(healthy,true);complete();}}});
  worker.start();
  try{await done;assert.deepEqual(calls,["webhook","paid","pending","risk"]);}finally{await worker.stop();}
});
