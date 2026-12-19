import test from "node:test";
import assert from "node:assert/strict";
import {mountPhotoPreview} from "../js/photo-tool-preview.js";
test("local file preview, responsive choices and account route without network",()=>{
  const elements=new Map(), listeners=new Map(), revoked=[];
  const el=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,disabled:false,files:[],classList:{add(){},remove(){}},
      addEventListener(name,fn){listeners.set(id+":"+name,fn);},removeAttribute(name){delete this[name];}});
    return elements.get(id);
  };
  const doc={getElementById:el,querySelectorAll:()=>[]};
  const win={location:{hash:""},URL:{createObjectURL:()=>"blob:fixture",revokeObjectURL:u=>revoked.push(u)},addEventListener:(name,fn)=>listeners.set("window:"+name,fn)};
  const form=el("job");form.elements={mode:{value:"upscale"},target:{value:"4k"},colorize:{checked:false}};
  mountPhotoPreview(doc,win);
  assert(el("go").disabled);
  el("file").files=[{type:"image/png",size:20}];listeners.get("file:change")();
  assert.equal(el("pick-img").src,"blob:fixture");assert(!el("pick-img").hidden);assert(el("pick-empty").hidden);
  assert.match(el("up-msg").textContent,/No file has been uploaded/);
  form.elements.mode.value="restore";form.elements.colorize.checked=true;listeners.get("job:change")();
  assert(el("o-size").hidden);assert(!el("o-repair").hidden);assert(!el("o-cz").hidden);
  form.elements.mode.value="both";form.elements.target.value="custom";listeners.get("job:change")();
  assert(!el("o-size").hidden);assert(!el("o-dims").hidden);
  let prevented=false;listeners.get("job:submit")({preventDefault:()=>{prevented=true;}});
  assert(prevented&&el("go").disabled);
  win.location.hash="#/account";listeners.get("window:hashchange")();
  assert(el("v-fix").hidden&&!el("preview-account").hidden);
  win.location.hash="#/photos";listeners.get("window:hashchange")();
  assert(el("v-fix").hidden&&el("preview-account").hidden&&!el("v-photos").hidden);
  win.location.hash="#/fix";listeners.get("window:hashchange")();
  assert(!el("v-fix").hidden&&el("v-photos").hidden);
  listeners.get("window:pagehide")({persisted:false});assert.deepEqual(revoked,["blob:fixture"]);
});
