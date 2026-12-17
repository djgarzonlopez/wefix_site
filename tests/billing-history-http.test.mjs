import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import {registerBillingPreview} from "../server/billing-preview.mjs";

const user={id:"customer",subject:"verified-subject"};
const cursor="f83dd588-19e4-443f-8ab3-023a25fe1812";
test("history HTTP route accepts one UUID cursor and rejects ambiguous or invalid queries",async()=>{
  const calls=[];
  const app=express();
  registerBillingPreview(app,{
    user:(req,res,next)=>{req.user=user;next();},
    sameOrigin:(_req,_res,next)=>next(),
    noStore:res=>res.set("Cache-Control","no-store"),
    config:{mode:"test",account:"acct_fixture"},
    service:{history:async(u,c)=>{calls.push({u,c});return {items:[],nextCursor:null};}}
  });
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  try{
    const base="http://127.0.0.1:"+server.address().port+"/api/billing/purchases";
    for(const suffix of ["","?cursor="+cursor]){
      const res=await fetch(base+suffix);
      assert.equal(res.status,200);assert.equal(res.headers.get("cache-control"),"no-store");
      assert.deepEqual(await res.json(),{mode:"test",items:[],nextCursor:null});
    }
    for(const suffix of ["?cursor=","?cursor=invalid","?cursor=00000000-0000-0000-0000-000000000000","?cursor="+cursor+"&cursor="+cursor,"?cursor[]="+cursor,"?limit=500","?offset=2"]){
      const res=await fetch(base+suffix);assert.equal(res.status,400);await res.json();
    }
    assert.deepEqual(calls,[{u:user,c:null},{u:user,c:cursor}]);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
