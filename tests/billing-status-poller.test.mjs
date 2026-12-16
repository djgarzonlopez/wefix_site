import test from "node:test";
import assert from "node:assert/strict";
import {statusPoller,STATUS_DELAYS} from "../js/billing-status-poller.js";

function fixture(overrides={}){
  const timers=new Map(),reads=[],statuses=[],errors=[],exhausted=[];
  let timer=0;
  const poller=statusPoller({
    schedule:(fn,delay)=>{timers.set(++timer,{fn,delay});return timer;},
    cancel:n=>timers.delete(n),delays:[1,2,3],
    read:async(id,signal)=>{reads.push({id,signal});return {id,state:"paid"};},
    onStatus:(p,id)=>{statuses.push({p,id});return true;},
    onError:(e,id)=>{errors.push({e,id});return true;},
    onExhausted:id=>exhausted.push(id),
    ...overrides
  });
  async function fire(){
    const next=timers.entries().next().value;
    assert.ok(next,"Expected a scheduled check");
    timers.delete(next[0]);next[1].fn();
    await new Promise(resolve=>setImmediate(resolve));
    return next[1].delay;
  }
  return {poller,timers,reads,statuses,errors,exhausted,fire};
}
test("finite polling, no overlapping checks, and no restart on duplicate start",async()=>{
  assert.equal(STATUS_DELAYS.length,9);
  const f=fixture();
  f.poller.start("purchase");f.poller.start("purchase");
  assert.equal(f.timers.size,1);
  assert.deepEqual([await f.fire(),await f.fire(),await f.fire()],[1,2,3]);
  assert.equal(f.reads.length,3);assert.equal(f.statuses.length,3);
  assert.deepEqual(f.exhausted,["purchase"]);assert.equal(f.timers.size,0);
});
test("pause preserves the unspent budget and resumes the same purchase",async()=>{
  const f=fixture();
  f.poller.start("purchase");assert.equal(await f.fire(),1);
  f.poller.pause();assert.equal(f.timers.size,0);
  f.poller.resume();assert.equal(await f.fire(),2);assert.equal(await f.fire(),3);
  assert.deepEqual(f.exhausted,["purchase"]);
});
test("terminal status and authentication errors stop polling",async()=>{
  const terminal=fixture({onStatus:()=>false});
  terminal.poller.start("purchase");await terminal.fire();
  assert.equal(terminal.timers.size,0);assert.deepEqual(terminal.exhausted,[]);
  const failed=fixture({read:async()=>{throw Object.assign(Error("unauthorized"),{status:401});},onError:e=>{assert.equal(e.status,401);return false;}});
  failed.poller.start("purchase");await failed.fire();
  assert.equal(failed.timers.size,0);assert.deepEqual(failed.exhausted,[]);
});
test("temporary read errors consume the finite budget",async()=>{
  const f=fixture({read:async()=>{throw Error("offline");}});
  f.poller.start("purchase");
  await f.fire();await f.fire();await f.fire();
  assert.equal(f.errors.length,3);assert.deepEqual(f.exhausted,["purchase"]);
});
test("stopping an in-flight read aborts it and ignores stale responses",async()=>{
  let resolveRead,signal;
  const f=fixture({read:async(id,s)=>{signal=s;return new Promise(resolve=>{resolveRead=resolve;});}});
  f.poller.start("old");await f.fire();
  assert.equal(f.timers.size,0);assert.equal(signal.aborted,false);
  f.poller.start("new");assert.equal(signal.aborted,true);
  resolveRead({id:"old",state:"fulfilled"});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.statuses,[]);assert.equal(f.timers.size,1);
  f.poller.stop();assert.equal(f.timers.size,0);
});
test("pausing an in-flight read does not restart before it settles",async()=>{
  let resolveRead,signal;
  const f=fixture({read:async(id,s)=>{signal=s;return new Promise(resolve=>{resolveRead=resolve;});}});
  f.poller.start("purchase");await f.fire();
  f.poller.pause();f.poller.resume();assert.equal(signal.aborted,true);assert.equal(f.timers.size,0);
  resolveRead({id:"purchase",state:"paid"});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(f.statuses,[]);assert.equal(f.timers.size,1);
  assert.equal(f.timers.values().next().value.delay,2);
  f.poller.stop();
});
