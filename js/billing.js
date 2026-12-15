import {loadStripeJs,initialise,appearance,confirmPayment} from "./stripe-checkout.js";
const $=id=>document.getElementById(id);
const say=message=>{$("billing-status").textContent=message;};
let key,mode;
let attempt,quote,actions,element,busy=false,confirmed=false;
const validId=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
function remember(value){sessionStorage.setItem(key,JSON.stringify(value));attempt=value;}
async function api(path,body){
  const res=await fetch("/api/billing/"+path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(!res.ok)throw Object.assign(Error("Payment request unavailable. Please try again or check your account."),{status:res.status});
  return res.json();
}
function renderStatus(p){
  $("payment").hidden=true;$("packages").hidden=true;$("retry").hidden=true;
  $("check-status").hidden=!["pending","paid"].includes(p.state);
  if(p.state==="fulfilled"){sessionStorage.removeItem(key);say(mode==="test"?"Test payment verified. Test credits recorded; no spendable credits added.":"Payment verified. Your credits are available.");}
  else if(p.state==="paid")say("Payment verified. Your credits are being added.");
  else if(p.state==="review")say("Your payment requires review. Do not pay again.");
  else if(p.state==="expired"){sessionStorage.removeItem(key);say("This checkout expired without payment. Return to your account to start again.");}
  else if(p.resumable){confirmed=false;remember({...attempt,confirming:false});$("retry").hidden=false;say("Your payment has not completed. Resume the same checkout to try again.");}
  else say("Payment is not yet verified. Check status before trying again.");
}
async function check(){
  if(!attempt||busy)return;
  busy=true;$("check-status").disabled=true;
  try{const p=await api("purchases/"+attempt.purchaseId+"/recover",{});renderStatus(p);}
  catch{say("Unable to verify payment yet. Please check again. Do not pay again.");$("check-status").hidden=false;}
  finally{busy=false;$("check-status").disabled=false;}
}
async function start(pkg){
  if(busy||confirmed)return;
  busy=true;$("retry").hidden=true;$("packages").hidden=true;$("pay").disabled=true;
  try{
    if(!attempt)remember({packageId:pkg.id,purchaseId:crypto.randomUUID()});
    quote=await api("checkout",{packageId:attempt.packageId,purchaseId:attempt.purchaseId});
    if(quote.id!==attempt.purchaseId||quote.amount!==pkg.amount||quote.currency!==pkg.currency||quote.credits!==pkg.credits||!new RegExp("^cs_"+mode+"_[A-Za-z0-9]+$").test(quote.sessionId))throw Error("Quote mismatch");
    remember({...attempt,sessionId:quote.sessionId});
    const sdk=await loadStripeJs(),style=getComputedStyle(document.documentElement);
    element?.destroy();
    const initialized=await initialise(sdk,quote,appearance(name=>style.getPropertyValue(name)));
    actions=initialized.actions;element=initialized.element;
    $("payment").hidden=false;$("quote").textContent=quote.credits+" credits — "+initialized.total;
    element.mount($("payment-element"));$("pay").textContent="Pay "+initialized.total;$("pay").disabled=false;say("");
  }catch{say("Checkout could not be opened. Retry the same attempt or check payment status.");$("retry").hidden=false;$("check-status").hidden=false;}
  finally{busy=false;}
}
let catalogue=[];
$("retry").onclick=()=>{const pkg=catalogue.find(p=>p.id===attempt?.packageId);if(pkg)start(pkg);else say("This package is no longer available. Check your purchase history.");};
$("check-status").onclick=check;
$("pay").onclick=async()=>{
  if(busy||confirmed||!actions)return;
  busy=true;$("pay").disabled=true;
  try{
    // Persist before confirmation so reload never blindly starts a new payment.
    remember({...attempt,confirming:true});
    await confirmPayment(actions,quote);
    confirmed=true;element?.destroy();$("payment").hidden=true;
    say("Checking your payment…");
  }catch(err){
    // Ambiguous network errors must not cause a second payment attempt.
    confirmed=true;element?.destroy();$("payment").hidden=true;
    say("Payment confirmation did not complete. Check payment status before retrying.");
  }finally{busy=false;}
  $("check-status").hidden=false;await check();
};
(async()=>{
  try{
    const data=await api("packages");if(!["test","live"].includes(data.mode)||!/^acct_[A-Za-z0-9]+$/.test(data.account)||!Array.isArray(data.packages))throw Error();
    mode=data.mode;key="wefix-checkout-v2-"+data.account+"-"+mode;catalogue=data.packages;
    const returned=new URL(location.href).searchParams.get("session_id");
    if(returned){if(!new RegExp("^cs_"+mode+"_[A-Za-z0-9]+$").test(returned))throw Error();const p=await api("return",{sessionId:returned});history.replaceState(null,"",location.pathname);remember({purchaseId:p.id,packageId:p.packageId,sessionId:returned,confirming:true});confirmed=true;await check();return;}
    const stored=JSON.parse(sessionStorage.getItem(key)||"null");
    if(stored&&validId(stored.purchaseId)&&typeof stored.packageId==="string")attempt=stored;
    const outstanding=(await api("outstanding")).purchase;
    if(outstanding){remember({purchaseId:outstanding.id,packageId:outstanding.packageId,confirming:true});confirmed=true;await check();return;}
    if(attempt?.confirming){confirmed=true;await check();return;}
    if(attempt){const pkg=catalogue.find(p=>p.id===attempt.packageId);if(pkg){await start(pkg);return;}throw Error();}
    for(const pkg of catalogue){
      const b=document.createElement("button");b.type="button";b.className="btn big";
      // Intl currency fraction digits are ISO defaults; the provider total
      // is checked again before payment. Sandbox catalogue must be reviewed.
      const fmt=new Intl.NumberFormat(undefined,{style:"currency",currency:pkg.currency});
      b.textContent=pkg.credits+" credits — "+fmt.format(pkg.amount/10**fmt.resolvedOptions().maximumFractionDigits);
      b.onclick=()=>start(pkg);$("package-list").append(b);
    }
  }catch{say("Checkout unavailable. Return to your account and try again.");}
})();
