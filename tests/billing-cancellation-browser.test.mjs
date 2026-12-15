import test from "node:test";
import assert from "node:assert/strict";
const id="a82d84b4-9a65-4e78-b055-315b7ba5e218",ownerScope="a".repeat(64),key="wefix-checkout-v3-acct_fixture-test-"+ownerScope;
const pkg={id:"small",credits:10,amount:100,currency:"eur"};
const pending={id,packageId:pkg.id,state:"pending",cancellable:true,resumable:true};
let scenario=0;
async function browser({outstanding=pending,cancelResult={...pending,state:"expired"},initialStorage=[]},run){
  const original=new Map(),storage=new Map(initialStorage),calls=[],nodes=new Map();
  function install(name,value){original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  const node=()=>({hidden:true,disabled:false,textContent:"",children:[],append(child){this.children.push(child);}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  get("packages").hidden=false;
  install("document",{getElementById:get,createElement:node});
  install("location",{href:"https://wefix.pics/billing/checkout",pathname:"/billing/checkout"});
  install("history",{replaceState(){}});
  install("sessionStorage",{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
  install("fetch",async(path,options)=>{
    calls.push({path,options});
    if(path.endsWith("/packages"))return Response.json({mode:"test",account:"acct_fixture",ownerScope,packages:[pkg]});
    if(path.endsWith("/outstanding"))return Response.json({purchase:outstanding});
    if(path.endsWith("/recover"))return Response.json(pending);
    if(path.endsWith("/cancel"))return cancelResult===null?Response.json({error:"unavailable"},{status:503}):Response.json(cancelResult);
    assert.fail("unexpected request "+path);
  });
  const until=async predicate=>{
    for(let i=0;i<30;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}
    assert.fail("browser did not reach expected state");
  };
  try{
    await import("../js/billing.js?scenario="+(++scenario));
    await until(()=>calls.some(c=>c.path.endsWith("/outstanding")));
    // Allow the initialization and JSON-response promises to settle.
    await new Promise(resolve=>setImmediate(resolve));
    await run({get,calls,storage,until});
  }finally{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
}
test("verified cancellation exposes fresh packages without creating another payment",async()=>{
  await browser({},async({get,calls,storage,until})=>{
    await until(()=>!get("cancel-checkout").hidden);
    assert.equal(get("packages").hidden,true);
    await get("cancel-checkout").onclick();
    assert.equal(get("packages").hidden,false);
    assert.equal(get("package-list").children.length,1);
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
