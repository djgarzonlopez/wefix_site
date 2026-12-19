import test from "node:test";
import assert from "node:assert/strict";
import {mountCreditHistory} from "../js/credit-history.js";
const id="a82d84b4-9a65-4e78-b055-315b7ba5e218",older="550e8400-e29b-41d4-a716-446655440000";
const item=(id,credits)=>({id,date:"2026-12-19T00:00:00.000Z",credits,kind:"purchase"});
function fixture(responses){
  const events=new Map(),nodes=new Map(),calls=[];
  function node(){return {hidden:true,children:[],_text:"",get textContent(){return this._text;},set textContent(v){this._text=v;this.children=[];},append(el){this.children.push(el);},setAttribute(){},get onclick(){return this.click;},set onclick(fn){this.click=fn;},addEventListener(name,fn){this[name]=fn;}};}
  const get=id=>{if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);};
  const doc={getElementById:get,createElement:node,visibilityState:"visible",addEventListener:(name,fn)=>events.set(name,fn)};
  const win={addEventListener:(name,fn)=>events.set(name,fn)};
  const fetchImpl=async(path,options)=>{calls.push(path);assert.equal(options.cache,"no-store");const value=responses.shift();if(value instanceof Error)throw value;return Response.json(value);};
  return {doc,win,get,calls,events,fetchImpl};
}
async function until(predicate){for(let i=0;i<50;i++){if(predicate())return;await new Promise(r=>setImmediate(r));}assert.fail("Credit history did not render");}
test("credit history shows purchases from actual receipts and pages, then refreshes",async()=>{
  const f=fixture([{mode:"test",available:true,items:[item(id,20)],nextCursor:id},{mode:"test",available:true,items:[item(older,100)],nextCursor:null},{mode:"test",available:true,items:[],nextCursor:null}]);
  mountCreditHistory(f.doc,f.win,f.fetchImpl);
  const rows=f.get("credit-history-rows"),more=f.get("credit-history-more");
  await until(()=>rows.children.length===1);
  assert.deepEqual(rows.children[0].children.slice(1).map(c=>c.textContent),["Credits purchased","+20"]);
  const nav=f.get("credit-pagination");assert(!nav.hidden);nav.children.at(-1).click();await until(()=>rows.children[0]?.children[2]?.textContent==="+100");
  assert.equal(f.calls[1],"/api/billing/credit-history?pageSize=10&cursor="+id);
  assert(more.hidden);assert(!nav.hidden);f.events.get("wefix:credits-changed")();
  await until(()=>f.get("credit-history-status").textContent==="No credit changes yet.");
  assert.equal(rows.children.length,0);
});
test("unconnected live credit history never invents ledger entries",async()=>{
  const f=fixture([{mode:"live",available:false,items:[],nextCursor:null}]);
  mountCreditHistory(f.doc,f.win,f.fetchImpl);
  await until(()=>f.get("credit-history-status").textContent==="Credit history is not connected yet.");
  assert(f.get("credit-history-table").hidden);
});
