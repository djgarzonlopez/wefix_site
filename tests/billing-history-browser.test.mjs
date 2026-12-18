import test from "node:test";
import assert from "node:assert/strict";
const purchase=n=>({id:"00000000-0000-4000-8000-"+String(n).padStart(12,"0"),state:"fulfilled",credits:10,amount:100,currency:"eur",createdAt:"2026-12-01T00:00:00Z"});
const first=Array.from({length:50},(_,i)=>purchase(53-i));
const page={mode:"test",items:first,nextCursor:first.at(-1).id};
let scenario=0;
async function browser(responses,run){
  const original=new Map(),nodes=new Map(),calls=[];
  function install(name,value){original.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,configurable:true,writable:true});}
  const node=tag=>({tag,hidden:true,disabled:false,textContent:"",children:[],attributes:{},
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},setAttribute(key,value){this.attributes[key]=value;}});
  const get=id=>{if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);};
  install("document",{getElementById:get,createElement:node});
  install("fetch",async path=>{calls.push(path);const next=responses.shift();assert.ok(next,"unexpected fetch");return Response.json(next);});
  const until=async predicate=>{for(let i=0;i<30;i++){if(predicate())return;await new Promise(resolve=>setImmediate(resolve));}assert.fail("history did not reach expected state");};
  try{
    await import("../js/purchase-history.js?scenario="+(++scenario));
    await until(()=>get("purchase-list").attributes["aria-busy"]==="false");
    await run({get,calls});
  }finally{for(const [name,descriptor] of original){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}}
}
test("history loads older pages, preserves test copy and refreshes from the beginning",async()=>{
  await browser([page,{mode:"test",items:[purchase(3),purchase(2),purchase(1)],nextCursor:null},{mode:"test",items:[purchase(54)],nextCursor:null}],async({get,calls})=>{
    const list=get("purchase-list"),older=get("load-older");
    assert.equal(list.children.length,50);assert.equal(older.hidden,false);
    assert.equal(list.children[0].children[1].textContent,"Test credits recorded");
    assert.match(get("history-caption").textContent,/cannot be spent/);
    await older.onclick();
    assert.equal(list.children.length,53);assert.equal(older.hidden,true);
    assert.match(get("history-status").textContent,/All purchases loaded/);
    assert.equal(calls[1],"/api/billing/purchases?cursor="+page.nextCursor);
    await get("refresh-history").onclick();
    assert.equal(list.children.length,1);assert.equal(older.hidden,true);
    assert.equal(calls[2],"/api/billing/purchases");
  });
});
test("duplicate or foreign-mode page never replaces or appends to existing history",async()=>{
  await browser([page,{mode:"test",items:[first[0]],nextCursor:null},{mode:"live",items:[purchase(3)],nextCursor:null},{mode:"test",items:[purchase(3)],nextCursor:null}],async({get})=>{
    const list=get("purchase-list"),older=get("load-older");
    await older.onclick();assert.equal(list.children.length,50);assert.equal(older.hidden,false);
    assert.match(get("history-status").textContent,/Unable to load older/);
    await older.onclick();assert.equal(list.children.length,50);assert.equal(older.hidden,false);
    await older.onclick();assert.equal(list.children.length,51);assert.equal(older.hidden,true);
  });
});

test("unpaid checkout attempts are not rendered as purchases",async()=>{
  await browser([{mode:"test",items:[{...purchase(1),state:"expired"}],nextCursor:null}],async({get})=>{
    assert.equal(get("purchase-list").children.length,0);assert.equal(get("refresh-history").hidden,false);
  });
});
