// Discover only sessions belonging to the persisted Stripe Customer and
// purchase reference. Never infer that an ambiguous checkout is unpaid.
const invalid=()=>Object.assign(Error("Checkout recovery unavailable"),{status:409});
const sessionId=(id,mode)=>typeof id==="string"&&id.length<=255&&new RegExp("^cs_"+mode+"_[A-Za-z0-9]+$").test(id);
export function checkoutMatches(p,s,mode){
  return ["test","live"].includes(mode)&&sessionId(s?.id,mode)&&
    (!p.session_id||s.id===p.session_id)&&s.client_reference_id===p.id&&s.metadata?.wefix_purchase_id===p.id&&
    s.mode==="payment"&&s.livemode===(mode==="live")&&s.amount_total===p.amount&&s.currency===p.currency&&
    (!p.stripe_customer_id||s.customer===p.stripe_customer_id);
}
export async function findUnboundCheckout(stripe,p,mode){
  if(p.session_id||!p.stripe_customer_id)return null;
  if(!/^cus_[A-Za-z0-9]+$/.test(p.stripe_customer_id)||!["test","live"].includes(mode))throw invalid();
  const created=Math.floor(new Date(p.created_at).getTime()/1000);
  if(!Number.isSafeInteger(created)||created<=120)throw invalid();
  // Allow clock skew around reservation creation. Complete the bounded
  // pagination before choosing a match, so duplicate references fail closed.
  const since=created-120,seen=new Set();
  let cursor,match=null;
  await stripe.account();
  for(let page=0;page<5;page++){
    const list=await stripe.sessionsForCustomer(p.stripe_customer_id,since,cursor);
    if(list?.object!=="list"||!Array.isArray(list.data)||list.data.length>100||
      typeof list.has_more!=="boolean"||(list.has_more&&list.data.length===0))throw invalid();
    for(const s of list.data){
      if(!sessionId(s?.id,mode)||s.customer!==p.stripe_customer_id||s.livemode!==(mode==="live")||
        !Number.isSafeInteger(s.created)||s.created<since||seen.has(s.id))throw invalid();
      seen.add(s.id);
      if(s.client_reference_id===p.id||s.metadata?.wefix_purchase_id===p.id){
        if(!checkoutMatches(p,s,mode)||match)throw invalid();
        match=s;
      }
    }
    if(!list.has_more)return match;
    cursor=list.data.at(-1).id;
  }
  throw invalid();
}
