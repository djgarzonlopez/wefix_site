"use strict";
const $=id=>document.getElementById(id);
const status=$("app-status");
let photos=[],config={},busy=false;
const call=async(op,input={})=>{
  const res=await fetch("/api/wefix/"+op,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(input)});
  if(res.status===401){location.assign("/sign-in");throw Error("Please sign in");}
  if(!res.ok)throw Error(res.status===429?"Please try again later.":"Unable to complete the request. Check your photo and credits.");
  return res.json();
};
const make=(tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;return e;};
function action(label,fn){const b=make("button",label);b.type="button";b.className="btn quiet";b.onclick=()=>run(fn);return b;}
function resultLink(value){
  // The processing bridge supplies only owner-authorized same-origin media paths.
  if(typeof value!=="string"||!/^\/api\/wefix-media\/[A-Za-z0-9/_-]+(?:\?[A-Za-z0-9%&=_-]+)?$/.test(value))return null;
  return value;
}
async function run(fn){if(busy)return;busy=true;status.textContent="Working…";try{await fn();status.textContent="Ready.";}catch(e){status.textContent=e.message||"Try again.";}finally{busy=false;}}
async function refresh(){
  const [p,ph,o,r,c,cfg]=await Promise.all(["profile","photos","orders","results","credits","config"].map(op=>call(op)));
  config=cfg;$("balance").textContent=String(p.credits);
  $("cost").textContent="Cost: "+String(cfg.costs?.upscale??"Unavailable")+" credits";
  const selected=$("original").value;photos=ph.items||[];
  $("original").replaceChildren(...photos.map(x=>{const option=make("option",x.width+" × "+x.height+" · "+x.id.slice(0,8));option.value=x.id;return option;}));
  if(photos.some(x=>x.id===selected))$("original").value=selected;
  $("jobs").replaceChildren(...(o.items||[]).map(x=>{const a=make("article","");a.className="app-panel";a.append(make("strong","Upscale · "+x.status));if(["queued","running"].includes(x.status))a.append(action("Cancel",async()=>{await call("cancel-order",{id:x.id});await refresh();}));return a;}));
  $("results").replaceChildren(...(r.items||[]).map(x=>{
    const a=make("article","");a.className="app-panel";a.append(make("h3",x.width+" × "+x.height));
    const url=resultLink(x.url);if(url){const img=make("img","");img.src=url;img.alt="Your upscaled photo";img.loading="lazy";a.append(img);const l=make("a","Download");l.href=url;l.download=x.name||"wefix.png";a.append(l);}
    a.append(action("Delete",async()=>{if(confirm("Delete this result?")){await call("delete-result",{id:x.id});await refresh();}}));return a;
  }));
  $("credit-history").replaceChildren(...(c.items||[]).map(x=>make("p",String(x.delta)+" credits · "+String(x.reason))));
}
$("upload-form").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
  const file=$("photo").files[0];if(!file||file.size>25*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)||!$("consent").checked)throw Error("Choose an accepted photo under 25 MB and confirm consent.");
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});
  const p=await call("upload",{data,consent:true});await refresh();$("original").value=p.id;
});});
$("order-form").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
  if(!$("original").value||!Number.isInteger(config.costs?.upscale))throw Error("Choose a photo first.");
  if(!confirm("Use "+config.costs.upscale+" credits to upscale this photo?"))return;
  await call("create-order",{photo:$("original").value,target:$("target").value});await refresh();
});});
run(refresh);setInterval(()=>{if(!busy&&!document.hidden)run(refresh);},15000);
