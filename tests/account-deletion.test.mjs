import test from "node:test";
import assert from "node:assert/strict";
import {requestDeletion,deletionPending,retryErasureOne} from "../server/account-deletion.mjs";
import {eraseRemote,erasureConfigured} from "../server/account-erasure.mjs";
import {createHmac} from "node:crypto";
const user={id:"customer",subject:"verified-google-subject",email:"test@example.invalid"};
function fixture({outstanding=false,existing=null,fail=false}={}){
  const calls=[];
  const conn={query:async(sql,args)=>{
    calls.push({sql,args});
    if(sql.startsWith("SELECT id,state"))return {rows:existing?[existing]:[]};
    if(sql.startsWith("SELECT 1 FROM wefix_purchases"))return {rowCount:outstanding?1:0};
    if(sql.startsWith("INSERT INTO"))return {rows:[{id:args[0],state:args[2]}]};
    if(sql.startsWith('DELETE FROM "session"')&&fail)throw Error("failure");
    return {rows:[],rowCount:0};
  },release:()=>calls.push({sql:"release"})};
  return {calls,pool:{connect:async()=>conn}};
}
test("deletion intent revokes sessions atomically and holds unresolved payments for review",async()=>{
  for(const outstanding of [false,true]){
    const {calls,pool}=fixture({outstanding});
    assert.equal((await requestDeletion(pool,user)).state,outstanding?"financial_review":"requested");
    assert.equal(calls[0].sql,"BEGIN");
    assert.deepEqual(calls[1].args,["wefix-account:customer"]);
    assert.ok(calls.some(c=>c.sql.startsWith('DELETE FROM "session"')));
    assert.equal(calls.at(-2).sql,"COMMIT");
  }
});
test("duplicate request returns original receipt; failed revocation rolls back",async()=>{
  const existing={id:"receipt",state:"requested"};
  const a=fixture({existing});
  assert.deepEqual(await requestDeletion(a.pool,user),existing);
  assert.ok(!a.calls.some(c=>c.sql.startsWith("INSERT")));
  const b=fixture({fail:true});
  await assert.rejects(requestDeletion(b.pool,user));
  assert.equal(b.calls.at(-2).sql,"ROLLBACK");
});
test("pending deletion blocks identity admission",async()=>{
  assert.equal(await deletionPending({query:async(sql,args)=>{assert.deepEqual(args,[user.id]);return {rowCount:1};}},user.id),true);
});

test("erasure uses isolated credential and stable receipt with fresh nonces",async()=>{
  const env={MAI_WEFIX_CONTROL_URL:"https://control.example.invalid",MAI_WEFIX_SERVICE_SECRET:"a".repeat(48),MAI_WEFIX_CREDIT_SECRET:"b".repeat(48),MAI_WEFIX_ERASURE_SECRET:"c".repeat(48)};
  const request={...user,id:"f83dd588-19e4-443f-8ab3-023a25fe1812"},nonces=[];
  const fetcher=async(url,opt)=>{
    const path="/internal/wefix/v1/erase-account",h=opt.headers;
    assert.equal(url,env.MAI_WEFIX_CONTROL_URL+path);
    assert.deepEqual(JSON.parse(opt.body),{identity:{subject:user.subject,email:user.email},input:{request_id:request.id}});
    assert.equal(h["x-wefix-signature"],createHmac("sha256",env.MAI_WEFIX_ERASURE_SECRET).update(h["x-wefix-timestamp"]+"\n"+h["x-wefix-nonce"]+"\n"+path+"\n"+opt.body).digest("hex"));
    nonces.push(h["x-wefix-nonce"]);
    return Response.json({request_id:request.id,state:"complete"});
  };
  assert.equal(await eraseRemote(request,env,fetcher),"complete");
  assert.equal(await eraseRemote(request,env,fetcher),"complete");
  assert.notEqual(nonces[0],nonces[1]);
  assert.equal(erasureConfigured({...env,MAI_WEFIX_ERASURE_SECRET:env.MAI_WEFIX_CREDIT_SECRET}),false);
  await assert.rejects(eraseRemote(request,env,async()=>Response.json({request_id:"other",state:"complete"})));
});
test("coordinator retries lost responses, waits for jobs and clears identity only on completion",async()=>{
  for(const outcome of ["lost","processing","complete"]){
    const row={...user,id:"receipt",attempts:3},calls=[];
    const pool={query:async(sql,args)=>{calls.push({sql,args});return {rows:calls.length===1?[row]:[],rowCount:1};}};
    assert.equal(await retryErasureOne(pool,async r=>{assert.equal(r.id,row.id);if(outcome==="lost")throw Error("lost");return outcome;}),true);
    assert.match(calls[0].sql,/SKIP LOCKED/);
    assert.match(calls[0].sql,/NOT EXISTS/);
    assert.deepEqual(calls[1].args,[row.id,3]);
    assert.match(calls[1].sql,/attempts=\$2/);
    if(outcome==="complete")assert.match(calls[1].sql,/state='support',subject=NULL,email=NULL/);
    else assert.match(calls[1].sql,outcome==="lost"?/5 minutes/:/1 minute/);
  }
  assert.equal(await retryErasureOne({query:async()=>({rows:[]})},async()=>assert.fail("no candidate")),false);
});
