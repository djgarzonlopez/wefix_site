import {loadStripeJs,initialise,appearance,confirmPayment} from "./stripe-checkout.js";
const $=id=>document.getElementById(id);
const say=message=>{$("billing-status").textContent=message;};
let key,mode;
let attempt,quote,actions,element,busy=false,confirmed=false;
let catalogue=[];
const validId=v=>typeof v==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
function remember(value){sessionStorage.setItem(key,JSON.stringify(value));attempt=value;}
async function api(path,body){
  const res=await fetch("/api/billing/"+path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(!res.ok)throw Object.assign(Error("Payment request unavailable. Please try again or check your account."),{status:res.status});
  return res.json();
}
function closeElement(){
  element?.destroy();element=null;actions=null;quote=null;
  $("payment").hidden=true;$("pay").disabled=true;
}
function clearAttempt(){
  sessionStorage.removeItem(key);attempt=null;confirmed=false;closeElement();
}
function showPackages(message){
  clearAttempt();$("packages").hidden=false;$("retry").hidden=true;
  $("cancel-checkout").hidden=true;$("check-status").hidden=true;say(message);
}
function renderStatus(p){
  if(!attempt||p.id!==attempt.purchaseId||!["pending","paid","fulfilled","review","expired"].includes(p.state))throw Error("Unexpected purchase status");
  closeElement();$("packages").hidden=true;$("retry").hidden=true;$("cancel-checkout").hidden=true;
  $("check-status").hidden=!["pending","paid"].includes(p.state);
  if(p.state==="fulfilled"){clearAttempt();say(mode==="test"?"Test payment verified. Test credits recorded; no spendable credits added.":"Payment verified. Your credits are available.");}
  else if(p.state==="paid")say("Payment verified. Your credits are being added.");
  else if(p.state==="review")say("Your payment requires review. Do not pay again.");
  else if(p.state==="expired")showPackages("This checkout closed without payment. You can choose another package.");
  else {
    $("cancel-checkout").hidden=p.cancellable!==true;
    if(p.resumable&&catalogue.some(pkg=>pkg.id===attempt.packageId)){
      confirmed=false;remember({...attempt,confirming:false});$("retry").hidden=false;
      say("Your payment has not completed. Resume the same checkout to try again, or cancel it if available.");
    }else if(p.cancellable)say("This checkout can no longer be resumed. Cancel it to choose another package.");
    else say("Payment is not yet verified. Check status before trying again.");
  }
}
async function check(){
  if(!attempt||busy)return;
  busy=true;$("check-status").disabled=true;$("cancel-checkout").disabled=true;
  try{
    const p=await api("purchases/"+attempt.purchaseId+"/recover",{});renderStatus(p);
  }catch(err){
    // Local attempt may predate any durable reservation. Discover the
    // authoritative outstanding row before allowing a fresh checkout.
    let recovered=false;
    if(err?.status===404){
      try{
        const outstanding=(await api("outstanding")).purchase;
        if(!outstanding){showPackages("No active purchase found. Choose a package to continue.");recovered=true;}
        else if(validId(outstanding.id)){
          remember({purchaseId:outstanding.id,packageId:outstanding.packageId,confirming:true});confirmed=true;
          renderStatus(await api("purchases/"+attempt.purchaseId+"/recover",{}));recovered=true;
        }
      }catch{}
    }
    if(!recovered){say("Unable to verify payment yet. Please check again. Do not pay again.");$("check-status").hidden=false;$("cancel-checkout").hidden=true;}
  }finally{busy=false;$("check-status").disabled=false;$("cancel-checkout").disabled=false;}
}
async function cancelCheckout(){
  if(!attempt||busy)return;
  busy=true;confirmed=true;$("cancel-checkout").disabled=true;$("check-status").disabled=true;
  closeElement();$("retry").hidden=true;$("cancel-checkout").hidden=true;
  try{
    remember({...attempt,confirming:true});
    const p=await api("purchases/"+attempt.purchaseId+"/cancel",{});
    renderStatus(p);
  }catch{
    say("Unable to confirm that this checkout was cancelled. Check payment status before paying again.");
    $("check-status").hidden=false;
  }finally{busy=false;$("cancel-checkout").disabled=false;$("check-status").disabled=false;}
}
async function start(pkg){
  if(busy||confirmed)return;
  busy=true;$("retry").hidden=true;$("packages").hidden=true;$("cancel-checkout").hidden=true;$("pay").disabled=true;
  let verify=false;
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
    element.mount($("payment-element"));$("pay").textContent="Pay "+initialized.total;$("pay").disabled=false;
    $("cancel-checkout").hidden=false;say("");
  }catch(err){
    closeElement();
    if(err?.status===409){
      // Another tab may have reserved the purchase first. Recover that
      // authoritative ID instead of repeatedly attempting a different one.
      try{
        const outstanding=(await api("outstanding")).purchase;
        if(outstanding&&validId(outstanding.id)){
          remember({purchaseId:outstanding.id,packageId:outstanding.packageId,confirming:true});
          confirmed=true;verify=true;
        }
      }catch{}
    }
    if(!verify){
      say(err?.status===429?"Too many checkout attempts. Please wait a minute and check status.":"Checkout could not be opened. Check payment status before retrying.");
      $("check-status").hidden=false;
      // Do not reopen an ambiguous Session without a status check.
      confirmed=true;if(attempt)remember({...attempt,confirming:true});
    }
  }finally{busy=false;}
  if(verify)await check();
}
$("retry").onclick=()=>{const pkg=catalogue.find(p=>p.id===attempt?.packageId);if(pkg)start(pkg);else say("This package is no longer available. Cancel the checkout if available.");};
$("check-status").onclick=check;
$("cancel-checkout").onclick=cancelCheckout;
$("pay").onclick=async()=>{
  if(busy||confirmed||!actions)return;
  busy=true;$("pay").disabled=true;$("cancel-checkout").hidden=true;
  try{
    // Persist before confirmation so reload never blindly starts a new payment.
    remember({...attempt,confirming:true});
    await confirmPayment(actions,quote);
    confirmed=true;closeElement();say("Checking your payment…");
  }catch{
    // Ambiguous network errors must not cause a second payment attempt.
    confirmed=true;closeElement();
    say("Payment confirmation did not complete. Check payment status before retrying.");
  }finally{busy=false;}
  $("check-status").hidden=false;await check();
};
(async()=>{
  try{
    const data=await api("packages");if(!["test","live"].includes(data.mode)||!/^acct_[A-Za-z0-9]+$/.test(data.account)||!Array.isArray(data.packages)||!/^[a-f0-9]{64}$/.test(data.ownerScope))throw Error();
    mode=data.mode;key="wefix-checkout-v3-"+data.account+"-"+mode+"-"+data.ownerScope;catalogue=data.packages;
    for(const pkg of catalogue){
      const b=document.createElement("button");b.type="button";b.className="btn big";
      const fmt=new Intl.NumberFormat(undefined,{style:"currency",currency:pkg.currency});
      b.textContent=pkg.credits+" credits — "+fmt.format(pkg.amount/10**fmt.resolvedOptions().maximumFractionDigits);
      b.onclick=()=>start(pkg);$("package-list").append(b);
    }
    const returned=new URL(location.href).searchParams.get("session_id");
    if(returned){if(!new RegExp("^cs_"+mode+"_[A-Za-z0-9]+$").test(returned))throw Error();const p=await api("return",{sessionId:returned});history.replaceState(null,"",location.pathname);remember({purchaseId:p.id,packageId:p.packageId,sessionId:returned,confirming:true});confirmed=true;await check();return;}
    let stored;
    try{stored=JSON.parse(sessionStorage.getItem(key)||"null");}catch{sessionStorage.removeItem(key);}
    if(stored&&validId(stored.purchaseId)&&typeof stored.packageId==="string")attempt=stored;
    const outstanding=(await api("outstanding")).purchase;
    if(outstanding){remember({purchaseId:outstanding.id,packageId:outstanding.packageId,confirming:true});confirmed=true;await check();return;}
    if(attempt){confirmed=true;await check();return;}
  }catch{say("Checkout unavailable. Return to your account and try again.");$("packages").hidden=true;}
})();
