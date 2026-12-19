import test from "node:test";
import assert from "node:assert/strict";
test("credit refresh after fulfilment is queued even during a prior balance fetch",async()=>{
  const original=new Map(),listeners=new Map(),docListeners=new Map(),nav={hidden:true},total={};
  function install(name,value){original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  let release,reads=0;
  install("window",{addEventListener:(name,fn)=>listeners.set(name,fn),dispatchEvent:()=>true});
  install("document",{getElementById:id=>id==="account-credits"?total:null,querySelector:()=>nav,querySelectorAll:()=>[nav],
    visibilityState:"visible",addEventListener:(name,fn)=>docListeners.set(name,fn)});
  install("location",{hash:"#/account"});
  install("BroadcastChannel",class{postMessage(){}close(){}});
  install("fetch",async(path,options)=>{
    assert.equal(path,"/api/billing/balance");assert.equal(options.cache,"no-store");
    if(++reads===1)await new Promise(resolve=>release=resolve);
    return Response.json({mode:"test",credits:reads*10});
  });
  const until=async predicate=>{for(let i=0;i<30;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}assert.fail("balance did not update");};
  try{
    await import("../js/account-ui.js");
    assert.equal(reads,1);
    listeners.get("wefix:credits-changed")();
    release();await until(()=>nav.textContent==="20 credits");
    assert.equal(total.textContent,"20 credits");
    listeners.get("pageshow")({persisted:true});await until(()=>nav.textContent==="30 credits");
    docListeners.get("visibilitychange")();await until(()=>nav.textContent==="40 credits");
  }finally{listeners.get("pagehide")?.();for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
});
