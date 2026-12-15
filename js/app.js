"use strict";
const $=id=>document.getElementById(id);
const status=$("app-status");
let photos=[],config={},busy=false;
const call=async(op,input={})=>{
  const res=await fetch("/api/wefix/"+op,{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(input)});
  if(res.status===401){location.assign("/sign-in");throw Error("Please sign in");}
  if(!res.ok)throw Error(res.status===402?"Not enough credits.":res.status===429?"Please try again later.":res.status===409?"Another request is in progress. Try again.":"Unable to complete the request. Check your photo and credits.");
  return res.json();
};
const make=(tag,txt)=>{const e=document.createElement(tag);e.textContent=txt;return e;};
function action(label,fn){const b=make("button",label);b.type="button";b.className="btn quiet";b.onclick=()=>run(fn);return b;}
function resultLink(value){
  if(typeof value!=="string"||!/^\/api\/wefix-media\/(?:photo|result)\/[a-f0-9-]{36}\/(?:full|thumb)$/.test(value))return null;
  return value;
}
function image(value,label){const url=resultLink(value);if(!url)return null;const el=make("img","");el.src=url;el.alt=label;el.loading="lazy";return el;}
function download(value,name){const url=resultLink(value);if(!url)return null;const a=make("a","Download");a.href=url;a.download=/^wefix-[a-f0-9]{8}\.(?:png|jpg|jpeg|webp)$/.test(name)?name:"wefix-photo";a.className="btn";return a;}
async function run(fn){if(busy)return;busy=true;status.textContent="Working…";try{await fn();status.textContent="Ready.";}catch(e){status.textContent=e.message||"Try again.";}finally{busy=false;}}
async function refresh(){
  const data=await call("dashboard"),p=data.profile,ph=data.photos,o=data.orders,r=data.results,c=data.credits,cfg=data.config;
  config=cfg;$("balance").textContent=String(p.credits);
  $("cost").textContent="Cost: "+String(cfg.costs?.upscale??"Unavailable")+" credits";
  const selected=$("original").value;photos=ph.items||[];
  $("original").replaceChildren(...photos.map(x=>{const option=make("option",x.width+" × "+x.height+" · "+x.id.slice(0,8));option.value=x.id;return option;}));
  if(photos.some(x=>x.id===selected))$("original").value=selected;
  $("jobs").replaceChildren(...(o.items||[]).map(x=>{const a=make("article","");a.className="app-panel";a.append(make("strong","Upscale · "+x.status));if(["queued","running"].includes(x.status)){const progress=make("progress","");progress.max=1;progress.value=Number(x.frac)||0;a.append(progress,make("span",x.stage_text||""),action("Cancel",async()=>{if(confirm("Cancel this job?")){await call("cancel-order",{id:x.id});await refresh();}}));}return a;}));
  $("originals").replaceChildren(...photos.map(x=>{const a=make("article","");a.className="app-panel";const img=image(x.thumb,"Your original photo");if(img)a.append(img);a.append(make("p",x.width+" × "+x.height),action("Use this photo",async()=>{$("original").value=x.id;$("order-form").scrollIntoView();}),action("Delete original",async()=>{if(confirm("Delete this original?")){await call("delete-photo",{id:x.id});await refresh();}}));return a;}));
  $("results").replaceChildren(...(r.items||[]).map(x=>{
    const a=make("article","");a.className="app-panel";a.append(make("h3",x.width+" × "+x.height));
    const compare=make("div","");compare.className="result-compare";
    const original=photos.find(p=>p.id===x.source),before=original&&image(original.url,"Original photo"),after=image(x.url,"Upscaled photo");
    if(before){const fig=make("figure","");fig.append(before,make("figcaption","Original"));compare.append(fig);}
    if(after){const fig=make("figure","");fig.append(after,make("figcaption","Upscaled"));compare.append(fig);}
    a.append(compare);const link=download(x.url,x.name);if(link)a.append(link);
    a.append(action("Report a problem",async()=>{const note=prompt("Describe what changed or went wrong (do not include private information).");if(note&&note.trim()){await call("report",{id:x.id,note:note.trim().slice(0,1000)});alert("Thank you. Your report was submitted.");}}),
      action("Delete result",async()=>{if(confirm("Delete this result?")){await call("delete-result",{id:x.id});await refresh();}}));return a;
  }));
  $("credit-history").replaceChildren(...(c.items||[]).map(x=>make("p",String(x.delta)+" credits · "+String(x.reason))));
}
$("upload-form").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
  const file=$("photo").files[0];if(!file||file.size>25*1024*1024||!["image/jpeg","image/png","image/webp"].includes(file.type)||!$("consent").checked)throw Error("Choose an accepted photo under 25 MB and confirm consent.");
  const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(",")[1]);reader.onerror=reject;reader.readAsDataURL(file);});
  const p=await call("upload",{data,consent:true});await refresh();$("original").value=p.id;$("photo").value="";
});});
$("order-form").addEventListener("submit",e=>{e.preventDefault();run(async()=>{
  const photo=$("original").value,target=$("target").value;
  if(!photo||!Number.isInteger(config.costs?.upscale))throw Error("Choose a photo first.");
  if(!confirm("Use "+config.costs.upscale+" credits to upscale this photo?"))return;
  // Retain the same request ID on a retry after an uncertain network response.
  const key="wefix-order:"+photo+":"+target;let request_id=sessionStorage.getItem(key);
  if(!request_id){request_id=crypto.randomUUID();sessionStorage.setItem(key,request_id);}
  await call("create-order",{photo,target,request_id});sessionStorage.removeItem(key);await refresh();
});});
$("delete-all").addEventListener("click",()=>run(async()=>{if(confirm("Delete all your WeFix originals and results? This cannot be undone.")){await call("delete-photos");await refresh();}}));
run(refresh);setInterval(()=>{if(!busy&&!document.hidden)run(refresh);},15000);
