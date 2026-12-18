const $=id=>document.getElementById(id);
let loading=false;
async function balance(){
  if(loading)return;loading=true;
  const total=$("account-credits"),note=$("account-credit-note"),nav=document.querySelector("[data-nav-credit]");
  try{
    const response=await fetch("/api/billing/balance",{credentials:"same-origin",cache:"no-store"});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(data.mode!=="test"||!Number.isSafeInteger(data.credits)||data.credits<0)throw Error();
    const label=new Intl.NumberFormat().format(data.credits)+" test credits";
    if(total)total.textContent=label;
    if(note)note.textContent="Recorded from verified test payments. Not available for photo processing.";
    if(nav){nav.textContent=label;nav.hidden=false;}
  }catch{
    if(total)total.textContent="Credit balance unavailable";
    if(note)note.textContent="Your purchase history is available.";
  }finally{loading=false;}
}
function refresh(){if(/^#\/account(?:$|\/)/.test(location.hash))balance();}
window.addEventListener("hashchange",refresh);
window.addEventListener("pageshow",e=>{if(e.persisted)balance();});
balance();
const cards=$("manage-cards");
if(cards)cards.onclick=async()=>{
  cards.disabled=true;$("cards-status").textContent="Opening Stripe…";
  try{
    const response=await fetch("/api/billing/payment-methods/portal",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"});
    if(!response.ok)throw Error();
    const data=await response.json(),url=new URL(data.url);
    if(url.origin!=="https://billing.stripe.com"||url.username||url.password||!url.pathname.startsWith("/p/session/"))throw Error();
    location.assign(url.href);
  }catch{$("cards-status").textContent="Payment methods are unavailable. Please try again later.";cards.disabled=false;}
};

let loadingCards=false;
async function loadCards(){
  if(!cards||loadingCards||location.hash!=="#/account/cards")return;
  loadingCards=true;const list=$("saved-cards"),status=$("saved-cards-status");
  status.textContent="Loading payment methods…";
  try{
    const response=await fetch("/api/billing/payment-methods",{credentials:"same-origin",cache:"no-store"});
    if(!response.ok)throw Error();
    const data=await response.json();
    if(!Array.isArray(data.cards)||data.cards.length>100)throw Error();
    const items=data.cards.map(card=>{
      if(!/^[a-z_]{1,24}$/.test(card.brand)||!/^\d{4}$/.test(card.last4)||!Number.isInteger(card.expMonth)||!Number.isInteger(card.expYear))throw Error();
      const li=document.createElement("li"),label=document.createElement("strong"),expiry=document.createElement("span");
      label.textContent=card.brand.replaceAll("_"," ").toUpperCase()+" •••• "+card.last4;
      expiry.textContent="Expires "+String(card.expMonth).padStart(2,"0")+"/"+card.expYear;
      li.append(label,expiry);return li;
    });
    list.replaceChildren(...items);status.textContent=items.length?"":"No saved cards yet.";
  }catch{list.replaceChildren();status.textContent="Unable to load saved cards. You can still manage them in Stripe.";}
  finally{loadingCards=false;}
}
window.addEventListener("hashchange",loadCards);
window.addEventListener("pageshow",e=>{if(e.persisted)loadCards();});
loadCards();
