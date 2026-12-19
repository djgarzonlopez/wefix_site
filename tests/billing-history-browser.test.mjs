import test from "node:test";
import assert from "node:assert/strict";
const purchase=n=>({id:"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),state:"fulfilled",credits:10,amount:100,currency:"eur",createdAt:"2026-12-01T00:00:00Z"});
const first=Array.from({length:10},(_,i)=>purchase(13-i));
const page={mode:"test",items:first,nextCursor:first.at(-1).id};
let scenario=0;
async function browser(responses,run){
  const original=new Map(),nodes=new Map(),calls=[];
  function install(name,value){original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  const node=tag=>{let text="";return {tag,hidden:true,disabled:false,children:[],attributes:{},
    get textContent(){return text;},set textContent(value){text=value;if(value==="")this.children=[];},
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(key,value){this.attributes[key]=value;}};};
  const get=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);};
  install("window",{addEventListener(){}});
  install("document",{getElementById:get,createElement:node});
  install("fetch",async path=>{calls.push(path);const next=responses.shift();assert.ok(next,"unexpected fetch");return Response.json(next);});
  const until=async predicate=>{for(let i=0;i<30;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}assert.fail("history did not reach expected state");};
  try{
    await import("../js/purchase-history.js?scenario="+(++scenario));
    await until(()=>get("purchase-list").attributes["aria-busy"]==="false");
    const button=label=>get("purchase-pagination").children.find(b=>b.textContent===label);
    await run({get,calls,button});
  }finally{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
}
test("history pages ten at a time with Previous and Next and replaces the visible page",async()=>{
  await browser([page,{mode:"test",items:[purchase(3),purchase(2),purchase(1)],nextCursor:null},page],async({get,calls,button})=>{
    const list=get("purchase-list"),nav=get("purchase-pagination");
    assert.equal(calls[0],"/api/billing/purchases?pageSize=10");
    assert.equal(list.children.length,10);assert.equal(nav.hidden,false);
    assert.equal(list.children[0].children[1].textContent,"Credits added");
    assert.match(get("history-caption").textContent,/Only verified payments/);
    assert.equal(button("Previous").disabled,true);assert.equal(button("Next").disabled,false);
    await button("Next").onclick();
    assert.equal(list.children.length,3);
    assert.equal(calls[1],"/api/billing/purchases?pageSize=10&cursor="+page.nextCursor);
    assert.equal(button("Next").disabled,true);assert.equal(button("2").attributes["aria-current"],"page");
    await button("Previous").onclick();
    assert.equal(list.children.length,10);assert.equal(calls[2],"/api/billing/purchases?pageSize=10");
  });
});
test("foreign-mode or duplicate page never replaces the visible history",async()=>{
  await browser([page,{mode:"live",items:[purchase(3)],nextCursor:null},{mode:"test",items:[purchase(3),purchase(3)],nextCursor:null},{mode:"test",items:[purchase(3)],nextCursor:null}],async({get,button})=>{
    const list=get("purchase-list"),refresh=get("refresh-history");
    await button("Next").onclick();assert.equal(list.children.length,10);
    assert.match(get("history-status").textContent,/Unable to load purchase history/);assert.equal(refresh.hidden,false);
    await refresh.onclick();assert.equal(list.children.length,10);
    await refresh.onclick();assert.equal(list.children.length,1);assert.equal(refresh.hidden,true);
  });
});

test("unpaid checkout attempts are not rendered as purchases",async()=>{
  await browser([{mode:"test",items:[{...purchase(1),state:"expired"}],nextCursor:null}],async({get})=>{
    assert.equal(get("purchase-list").children.length,0);assert.equal(get("refresh-history").hidden,false);
  });
});
