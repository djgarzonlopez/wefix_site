import test from "node:test";
import assert from "node:assert/strict";
import {billingWorker} from "../server/billing-worker.mjs";
const config={mode:"test"};
test("worker rejects invalid mode and invalid limits",()=>{
  const service={retryOne:async()=>false,reconcilePendingOne:async()=>false};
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
    retryOne:async()=>{calls.push("paid");return true;},
    reconcilePendingOne:async()=>{calls.push("pending");entered();await gate;return true;}
  }});
  worker.start();
  await started;
  assert.throws(()=>worker.start());
  let stopped=false;
  const stopping=worker.stop().then(()=>{stopped=true;});
  await Promise.resolve();
  assert.equal(stopped,false);
  release();await stopping;
  assert.deepEqual(calls,["paid","pending"]);
});
