export const purchaseStates=Object.freeze({
  pending:{label:"Payment not yet verified",detail:"Check the existing purchase before paying again.",refresh:true,receipt:false},
  paid:{label:"Payment received — adding credits",detail:"Your credits will be allocated automatically. You do not need to pay again.",refresh:true,receipt:true},
  fulfilled:{label:"Credits added",detail:"Payment verified and credits allocated.",refresh:false,receipt:true},
  expired:{label:"Checkout expired",detail:"This checkout expired without payment.",refresh:false,receipt:false},
  review:{label:"Payment under review",detail:"Do not pay again. Check your purchase status or contact support if needed.",refresh:true,receipt:false}
});
const validId=id=>typeof id==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export function purchaseView(p,mode="live"){
  if(!["test","live"].includes(mode))throw Error("Invalid payment mode");
  if(!p||!validId(p.id)||!Object.hasOwn(purchaseStates,p.state)||!Number.isSafeInteger(p.amount)||p.amount<1||
    !Number.isSafeInteger(p.credits)||p.credits<1||typeof p.currency!=="string"||! /^[a-z]{3}$/.test(p.currency))throw Error("Invalid purchase");
  const date=new Date(p.createdAt);
  if(!Number.isFinite(date.getTime()))throw Error("Invalid purchase date");
  // For now show the canonical minor-unit amount for currency exceptions
  // rather than misrepresent a Stripe amount via ISO fraction digits.
  const currency=p.currency.toUpperCase();
  const amount=["EUR","USD","GBP","CAD","AUD"].includes(currency)?
    new Intl.NumberFormat(undefined,{style:"currency",currency}).format(p.amount/100):
    p.amount+" minor units ("+currency+")";
  const copy=mode==="test"&&p.state==="fulfilled"?{label:"Test credits recorded",detail:"Test payment verified. These credits cannot be spent."}:
    mode==="test"&&p.state==="paid"?{label:"Test payment received",detail:"Test credits will be recorded automatically and cannot be spent."}:{};
  return {...purchaseStates[p.state],...copy,id:p.id,credits:p.credits,amount,date:date.toLocaleString()};
}
if(typeof document!=="undefined"){
  const $=id=>document.getElementById(id);
  const list=$("purchase-list"),status=$("history-status"),refresh=$("refresh-history"),older=$("load-older");
  let busy=false,mode=null,nextCursor=null,seen=new Set();
  async function api(path,body){
    const res=await fetch("/api/billing/"+path,{credentials:"same-origin",cache:"no-store",...(body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
    if(!res.ok)throw Error("Purchase information unavailable");
    return res.json();
  }
  function el(tag,text,className){
    const node=document.createElement(tag);node.textContent=text;if(className)node.className=className;return node;
  }
  function card(p){
    const v=purchaseView(p,mode),article=el("article","","panel");
    article.append(el("h2",v.credits+" credits — "+v.amount),el("p",v.label,"msg"),el("p",v.detail),el("p",v.date,"small"),el("p","Reference: "+v.id,"small"));
    const row=el("div","","row");
    if(v.receipt){
      const a=el("a","View Stripe receipt","btn ghost");a.href="/api/billing/purchases/"+encodeURIComponent(v.id)+"/receipt";a.target="_blank";a.rel="noopener noreferrer";row.append(a);
    }
    if(p.state==="pending"){
      const a=el("a","Resume or cancel checkout","btn ghost");a.href="/billing/checkout";row.append(a);
    }
    if(v.refresh){
      const b=el("button","Check status","btn ghost");b.type="button";b.onclick=async()=>{
        if(busy)return;busy=true;b.disabled=true;refresh.disabled=true;older.disabled=true;status.textContent="Checking purchase…";
        try{const updated=await api("purchases/"+encodeURIComponent(v.id)+"/refresh",{});if(updated.id!==v.id)throw Error();article.replaceWith(card(updated));status.textContent="Purchase status updated.";}
        catch{status.textContent="Unable to check status. Please try again; do not make a duplicate payment.";}
        finally{busy=false;b.disabled=false;refresh.disabled=false;older.disabled=false;}
      };row.append(b);
    }
    article.append(row);return article;
  }
  async function load(append=false){
    if(busy||append&&!nextCursor)return;
    const cursor=append?nextCursor:null;
    busy=true;refresh.disabled=true;older.disabled=true;list.setAttribute("aria-busy","true");status.textContent=append?"Loading older purchases…":"Loading purchases…";
    try{
      const data=await api("purchases"+(cursor?"?cursor="+encodeURIComponent(cursor):""));
      if(!["test","live"].includes(data.mode)||!Array.isArray(data.items)||data.items.length>50||
        (append&&mode!==data.mode)||
        !(data.nextCursor===null||validId(data.nextCursor)&&data.items.length===50&&data.nextCursor===data.items.at(-1)?.id&&data.nextCursor!==cursor))throw Error("Invalid history page");
      // Validate the full page before changing the displayed history.
      const ids=new Set(append?seen:[]);
      for(const p of data.items){
        purchaseView(p,data.mode);
        if(ids.has(p.id))throw Error("Repeated purchase");
        ids.add(p.id);
      }
      const previousMode=mode;mode=data.mode;
      let cards;
      try{cards=data.items.map(card);}catch(err){mode=previousMode;throw err;}
      if(append)list.append(...cards);else list.replaceChildren(...cards);
      seen=ids;nextCursor=data.nextCursor;older.hidden=!nextCursor;
      $("history-caption").textContent=mode==="test"?
        "Stripe test payments only. Recorded test credits cannot be spent. Purchases are shown newest first.":
        "Purchases are shown newest first. Your credit history in Account includes processing charges and other credit changes.";
      status.textContent=seen.size?(append&&!nextCursor?"All purchases loaded.":""):"No purchases yet.";
    }catch{status.textContent=append?"Unable to load older purchases. Please try again.":"Unable to load purchase history. Please try again.";}
    finally{busy=false;refresh.disabled=false;older.disabled=false;list.setAttribute("aria-busy","false");}
  }
  refresh.onclick=()=>load(false);older.onclick=()=>load(true);load();
}
