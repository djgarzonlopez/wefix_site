import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {Telemetry} from "../server/telemetry.mjs";

test("support reference correlates response logs without becoming a metric label",()=>{
  const telemetry=new Telemetry();
  const id=randomUUID();
  const line=JSON.parse(telemetry.observe("support",503,25,true,id));
  assert.equal(line.requestId,id);
  assert.equal(line.status,503);
  assert.equal(JSON.parse(JSON.parse(telemetry.drain())[0][1]).requestId,id);
  assert.ok(!telemetry.exposition().includes(id));
});
test("untrusted request reference values are omitted",()=>{
  const telemetry=new Telemetry();
  for(const id of [undefined,null,"customer@example.com","token=secret","x".repeat(1000)]){
    const line=JSON.parse(telemetry.observe("support",503,25,false,id));
    assert.equal(Object.hasOwn(line,"requestId"),false);
  }
});
