import test from "node:test";
import assert from "node:assert/strict";
import {requestDeletion,deletionPending} from "../server/account-deletion.mjs";
const user={id:"customer"};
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
