import test from "node:test";
import assert from "node:assert/strict";
const id="a82d84b4-9a65-4e78-b055-315b7ba5e218",ownerScope="a".repeat(64),key="wefix-checkout-v3-acct_fixture-test-"+ownerScope;
const pkg={id:"small",credits:10,amount:100,currency:"eur"};
const pending={id,packageId:pkg.id,state:"pending",cancellable:true,resumable:true};
let scenario=0;
async function browser({outstanding=pending,cancelResult={...pending,state:"expired"},initialStorage=[],recovery=pending,statuses=[],storageBlocked=false,returnQuery="",returnResult=null,outstandingGate=null,rawOutstanding=false,checkoutGate=null,packages=[pkg]},run){
  const original=new Map(),storage=new Map(initialStorage),calls=[],nodes=new Map(),timers=new Map(),listeners=new Map();
  let timerId=0;const replaced=[];
  function install(name,value){original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  const node=()=>({hidden:true,disabled:false,textContent:"",children:[],append(child){this.children.push(child);}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  get("packages").hidden=false;
  const events=[];install("dispatchEvent",event=>{events.push(event.type);return true;});
  const doc={getElementById:get,createElement:node,visibilityState:"visible",addEventListener:(name,fn)=>listeners.set(name,fn)};
  install("document",doc);
  install("setTimeout",(fn,ms)=>{const n=++timerId;timers.set(n,{fn,ms});return n;});
  install("clearTimeout",n=>timers.delete(n));
  install("location",{href:"https://wefix.pics/billing/checkout"+returnQuery,pathname:"/billing/checkout"});
  install("history",{replaceState(...args){replaced.push(args);}});
  const access=fn=>(...args)=>{if(storageBlocked)throw Error("storage denied");return fn(...args);};
  install("sessionStorage",{getItem:access(k=>storage.get(k)??null),setItem:access((k,v)=>storage.set(k,v)),removeItem:access(k=>storage.delete(k))});
  install("fetch",async(path,options)=>{
    calls.push({path,options});
    if(path.endsWith("/packages"))return Response.json({mode:"test",account:"acct_fixture",ownerScope,packages});
    if(path.endsWith("/checkout")&&checkoutGate){await checkoutGate;return Response.json({error:"unavailable"},{status:503});}
    if(path.endsWith("/return"))return returnResult?Response.json(returnResult):Response.json({error:"unavailable"},{status:503});
    if(path.endsWith("/outstanding")){if(outstandingGate)await outstandingGate;return Response.json(rawOutstanding?outstanding:{purchase:outstanding});}
    if(path.endsWith("/recover"))return recovery===null?Response.json({error:"missing"},{status:404}):Response.json(recovery);
    if(path.endsWith("/"+id)&&!options.method){const next=statuses.shift();if(!next)assert.fail("Unexpected status poll");return Response.json(next);}
    if(path.endsWith("/cancel"))return cancelResult===null?Response.json({error:"unavailable"},{status:503}):Response.json(cancelResult);
    assert.fail("unexpected request "+path);
  });
  const until=async predicate=>{
    for(let i=0;i<30;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}
    assert.fail("browser did not reach expected state");
  };
  try{
    await import("../js/billing.js?scenario="+(++scenario));
    await until(()=>calls.some(c=>c.path.endsWith("/outstanding"))||calls.some(c=>c.path.endsWith("/return"))||get("billing-status").textContent.startsWith("Unable to verify"));
    // Allow the initialization and JSON-response promises to settle.
    await new Promise(resolve=>setImmediate(resolve));
    await run({get,calls,storage,until,timers,doc,listeners,replaced,events,advance:async()=>{const first=timers.entries().next().value;assert.ok(first,"Expected scheduled poll");timers.delete(first[0]);first[1].fn();await new Promise(resolve=>setImmediate(resolve));}});
  }finally{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
}
test("verified cancellation exposes fresh packages without creating another payment",async()=>{
  await browser({},async({get,calls,storage,until})=>{
    await until(()=>!get("cancel-checkout").hidden);
    assert.equal(get("packages").hidden,true);
    await get("cancel-checkout").onclick();
    assert.equal(get("packages").hidden,false);
    assert.equal(get("package-list").children.length,1);
    const card=get("package-list").children[0];
    assert.equal(card.className,"wefix-package");
    assert.ok(card.children.some(c=>c.textContent==="10 credits"));
    assert.ok(card.children.some(c=>c.className==="wefix-package-cta"&&c.textContent.startsWith("Buy for ")));
    assert.equal(get("cancel-checkout").hidden,true);
    assert.equal(storage.has(key),false);
    assert.ok(calls.some(c=>c.path.endsWith("/"+id+"/cancel")&&c.options.method==="POST"));
    assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
  });
});
test("payment winning the cancellation race stays in fulfilment, not fresh checkout",async()=>{
  await browser({cancelResult:{...pending,state:"paid"}},async({get,until})=>{
    await until(()=>!get("cancel-checkout").hidden);
    await get("cancel-checkout").onclick();
    assert.equal(get("packages").hidden,true);
    assert.equal(get("cancel-checkout").hidden,true);
    assert.match(get("billing-status").textContent,/credits are being added/i);
  });
});
test("ambiguous cancellation cannot expose a fresh checkout",async()=>{
  await browser({cancelResult:null},async({get,until})=>{
    await until(()=>!get("cancel-checkout").hidden);
    await get("cancel-checkout").onclick();
    assert.equal(get("packages").hidden,true);
    assert.equal(get("check-status").hidden,false);
    assert.match(get("billing-status").textContent,/unable to confirm/i);
  });
});
test("another signed-in account does not reuse stored checkout attempts",async()=>{
  const foreign="wefix-checkout-v3-acct_fixture-test-"+"b".repeat(64);
  await browser({outstanding:null,initialStorage:[[foreign,JSON.stringify({purchaseId:id,packageId:pkg.id,confirming:true})]]},async({get,calls,storage})=>{
    assert.equal(get("packages").hidden,false);
    assert.equal(get("package-list").children.length,1);
    assert.equal(storage.has(foreign),true);
    assert.deepEqual(calls.map(c=>c.path),["/api/billing/packages","/api/billing/outstanding"]);
  });
});

test("paid checkout completes automatically using only local read-only status",async()=>{
  await browser({recovery:{...pending,state:"paid"},statuses:[{...pending,state:"paid"},{...pending,state:"fulfilled"}]},async({get,calls,storage,until,timers,advance,events} )=>{
    await until(()=>timers.size===1);
    assert.equal(get("packages").hidden,true);
    await advance();assert.equal(timers.size,1);
    await advance();await until(()=>!get("buy-more").hidden);
    assert.equal(timers.size,0);assert.equal(storage.has(key),false);
    assert.match(get("billing-status").textContent,/credits have been added/);
    assert.deepEqual(events,["wefix:credits-changed"]);
    const polls=calls.filter(c=>c.path.endsWith("/"+id));
    assert.equal(polls.length,2);
    assert.ok(polls.every(c=>!c.options.method));
    assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
    get("buy-more").onclick();
    assert.equal(get("packages").hidden,false);
    assert.equal(timers.size,0);
  });
});
test("hidden tab pauses automatic status and resumes without creating another payment",async()=>{
  await browser({recovery:{...pending,state:"paid"},statuses:[{...pending,state:"review"}]},async({get,until,timers,doc,listeners,advance})=>{
    await until(()=>timers.size===1);
    doc.visibilityState="hidden";listeners.get("visibilitychange")();assert.equal(timers.size,0);
    doc.visibilityState="visible";listeners.get("visibilitychange")();assert.equal(timers.size,1);
    await advance();assert.equal(timers.size,0);assert.equal(get("packages").hidden,true);
    assert.match(get("billing-status").textContent,/requires review/);
  });
});
test("unverified local status alone cannot enable payment resume or cancellation",async()=>{
  const uncertain={...pending,resumable:false,cancellable:false};
  await browser({recovery:uncertain,statuses:[pending,{...pending,state:"expired"}]},async({get,until,timers,advance})=>{
    await until(()=>timers.size===1);
    await advance();
    assert.equal(get("retry").hidden,true);assert.equal(get("cancel-checkout").hidden,true);
    await advance();assert.equal(get("packages").hidden,false);assert.equal(timers.size,0);
  });
});

test("packages remain unavailable while the authenticated outstanding lookup is unresolved",async()=>{
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await browser({outstanding:null,outstandingGate:gate},async({get,calls,until})=>{
    assert.equal(get("packages").hidden,true);
    assert.equal(get("package-list").children.length,1);
    await get("package-list").children[0].onclick();
    assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
    release();await until(()=>!get("packages").hidden);
  });
});
test("blocked session storage cannot prevent recovery and verified cancellation",async()=>{
  await browser({storageBlocked:true},async({get,until,calls})=>{
    await until(()=>!get("cancel-checkout").hidden);
    await get("cancel-checkout").onclick();
    assert.equal(get("packages").hidden,false);
    assert.ok(calls.some(c=>c.path.endsWith("/cancel")));
    assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
  });
});
test("malformed outstanding response cannot expose a new payment",async()=>{
  await browser({outstanding:{},rawOutstanding:true},async({get,until,calls})=>{
    await until(()=>get("billing-status").textContent.includes("Checkout unavailable"));
    assert.equal(get("packages").hidden,true);
    await get("package-list").children[0].onclick();
    assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
  });
});
test("temporary provider-return failure recovers the existing owner-scoped purchase",async()=>{
  await browser({returnQuery:"?session_id=cs_test_fixture",storageBlocked:true},async({get,until,calls,replaced})=>{
    await until(()=>!get("cancel-checkout").hidden);
    assert.equal(get("packages").hidden,true);
    assert.deepEqual(replaced,[[null,"","/billing/checkout"]]);
    assert.deepEqual(calls.map(c=>c.path),["/api/billing/packages","/api/billing/return","/api/billing/outstanding","/api/billing/purchases/"+id+"/recover"]);
    assert.deepEqual(JSON.parse(calls[1].options.body),{sessionId:"cs_test_fixture"});
  });
});
test("unverified return with no known purchase or a stale stored reference never opens packages",async()=>{
  for(const initialStorage of [[],[[key,JSON.stringify({purchaseId:id,packageId:pkg.id,confirming:true})]]]){
    await browser({returnQuery:"?session_id=cs_test_fixture",outstanding:null,initialStorage,recovery:null},async({get,until,calls})=>{
      await until(()=>/Unable to verify/.test(get("billing-status").textContent));
      assert.equal(get("packages").hidden,true);
      await get("package-list").children[0].onclick();
      assert.ok(!calls.some(c=>c.path.endsWith("/checkout")));
    });
  }
});
test("successful verified return renders fulfilled state without another provider reconciliation",async()=>{
  await browser({returnQuery:"?session_id=cs_test_fixture",returnResult:{...pending,state:"fulfilled"},storageBlocked:true},async({get,until,calls})=>{
    await until(()=>!get("buy-more").hidden);
    assert.match(get("billing-status").textContent,/credits have been added/);
    assert.deepEqual(calls.map(c=>c.path),["/api/billing/packages","/api/billing/return"]);
  });
});
test("ambiguous return parameter is rejected without provider access",async()=>{
  await browser({returnQuery:"?session_id=cs_test_one&session_id=cs_test_two"},async({get,until,calls,replaced})=>{
    await until(()=>get("billing-status").textContent.includes("Unable to verify"));
    assert.equal(get("packages").hidden,true);
    assert.deepEqual(calls.map(c=>c.path),["/api/billing/packages"]);
    assert.equal(replaced.length,1);
  });
});

test("checkout shows a loading indicator immediately while creating a payment form and clears it on recovery",async()=>{
  let release;const gate=new Promise(resolve=>release=resolve);
  await browser({outstanding:null,checkoutGate:gate,recovery:null},async({get,until})=>{
    await until(()=>!get("packages").hidden);
    const opening=get("package-list").children[0].onclick();
    assert.equal(get("payment-loading").hidden,false);
    assert.equal(get("payment-loading-label").textContent,"Loading secure payment form…");
    release();await opening;
    assert.equal(get("payment-loading").hidden,true);
  });
});

test("three catalogue cards use actual prices and mark only the lowest unit price",async()=>{
  const packages=[{id:"large_pack",credits:500,amount:2999,currency:"eur"},{id:"small_pack",credits:20,amount:249,currency:"eur"},{id:"medium_pack",credits:100,amount:799,currency:"eur"}];
  await browser({outstanding:null,packages},async({get})=>{
    const cards=get("package-list").children;
    assert.equal(cards.length,3);
    assert.deepEqual(cards.map(c=>c.children.find(n=>n.className==="wefix-package-name").textContent),["Small","Medium","Large"]);
    assert.deepEqual(cards.map(c=>c.children.find(n=>n.className==="wefix-package-credits").textContent),["20 credits","100 credits","500 credits"]);
    assert.deepEqual(cards.map(c=>c.className),["wefix-package","wefix-package","wefix-package best"]);
    assert.ok(cards[2].children.some(c=>c.textContent==="Best value"));
  });
});
