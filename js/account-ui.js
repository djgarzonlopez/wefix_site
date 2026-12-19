const $=id=>document.getElementById(id);
let loading=false,refreshQueued=false;
async function balance(){
  if(loading){refreshQueued=true;return;}loading=true;
  const total=$("account-credits"),note=$("account-credit-note"),nav=document.querySelector("[data-nav-credit]");
  try{
    const response=await fetch("/api/billing/balance",{credentials:"same-origin",cache:"no-store"});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(data.mode!=="test"||!Number.isSafeInteger(data.credits)||data.credits<0)throw Error();
    const label=new Intl.NumberFormat().format(data.credits)+" credits";
    if(total)total.textContent=label;
    if(note)note.textContent="";
    if(nav){nav.textContent=label;nav.hidden=false;}
  }catch{
    if(total)total.textContent="Credit balance unavailable";
    if(note)note.textContent="Your purchase history is available.";
    if(nav)nav.textContent="Credits";
  }finally{loading=false;if(refreshQueued){refreshQueued=false;void balance();}}
}
function refresh(){if(/^#\/account(?:$|\/)/.test(location.hash))balance();}
window.addEventListener("hashchange",refresh);
window.addEventListener("wefix:credits-changed",balance);
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible")balance();});
window.addEventListener("pageshow",e=>{if(e.persisted)balance();});
balance();
if($("manage-cards"))import("./card-manager.js").then(({mountCardManager})=>mountCardManager(document,window)).catch(()=>{$("cards-status").textContent="Unable to load payment methods.";});

if($("credit-history-table"))import("./credit-history.js").then(({mountCreditHistory})=>mountCreditHistory(document,window)).catch(()=>{$("credit-history-status").textContent="Unable to load credit history.";});
