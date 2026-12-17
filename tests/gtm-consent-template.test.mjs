import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {preferenceName,consentState} from "../js/analytics-consent.js";
const source=readFileSync(new URL("../deploy/analytics/consent-template.js",import.meta.url),"utf8");
const plain=v=>JSON.parse(JSON.stringify(v));
function execute(mode,values){
  const calls=[];
  const APIs={
    getCookieValues:(...args)=>{calls.push(["cookie",...args]);return values;},
    setDefaultConsentState:v=>calls.push(["default",plain(v)]),
    updateConsentState:v=>calls.push(["update",plain(v)])
  };
  runInNewContext(source,{require:name=>{
    assert(Object.hasOwn(APIs,name),"Unexpected template API: "+name);
    return APIs[name];
  },data:{mode,gtmOnSuccess:()=>calls.push(["success"]) }},{timeout:100});
  return calls;
}
test("native initialization grants only a single literal accepted cookie",()=>{
  for(const [values,accepted] of [[["accepted"],true],[[],false],[["rejected"],false],[["accepted","accepted"],false],[["accepted","rejected"],false],[["%61ccepted"],false],[["Accepted"],false],[undefined,false]]){
    assert.deepEqual(execute("initialize",values),[
      ["default",consentState(false)],["cookie",preferenceName,false],
      ["update",consentState(accepted)],["success"]
    ]);
  }
});
test("withdrawal and unknown modes deny even with a stale accepted cookie",()=>{
  for(const mode of ["withdraw",undefined,"unexpected",true])assert.deepEqual(execute(mode,["accepted"]),[
    ["update",consentState(false)],["success"]
  ]);
});
