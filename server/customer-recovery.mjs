// Recover a lost Customer-create response without creating a duplicate
// Customer after the provider's idempotency window. Metadata references are
// opaque, immutable reservation UUIDs; email is never a matching key.
const unavailable=()=>Object.assign(Error("Customer identity unavailable"),{status:409});
const full=(re,v,max)=>typeof v==="string"&&v.length<=max&&re.exec(v)?.[0]===v;
const validId=id=>full(/^cus_[A-Za-z0-9]+$/,id,255);
const validReference=ref=>full(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,ref,36);
export const CUSTOMER_RETRY_WINDOW_MS=23*3600000;
function matches(customer,row,mode,expectedId){
  return !!customer&&validId(customer.id)&&customer.deleted!==true&&
    customer.livemode===(mode==="live")&&customer.metadata?.wefix_customer_ref===row.reference&&
    (!expectedId||customer.id===expectedId);
}
export async function resolveStripeCustomer(stripe,row,mode,now=Date.now()){
  if(!["test","live"].includes(mode)||!validReference(row?.reference)||!Number.isFinite(now))throw unavailable();
  if(row.customer_id!==null&&row.customer_id!==undefined){
    if(!validId(row.customer_id))throw unavailable();
    const customer=await stripe.customer(row.customer_id);
    if(!matches(customer,row,mode,row.customer_id))throw unavailable();
    return customer;
  }
  const created=new Date(row.created_at).getTime();
  if(!Number.isFinite(created)||created>now+120000)throw unavailable();
  if(now-created<CUSTOMER_RETRY_WINDOW_MS){
    const customer=await stripe.createCustomer(row);
    if(!matches(customer,row,mode))throw unavailable();
    return customer;
  }
  // Stripe search is eventually consistent. Only use positive evidence
  // outside the retry window; absence is never permission to create.
  // Re-read the unique candidate by ID to verify the current object.
  const result=await stripe.customersByReference(row.reference);
  if(result?.object!=="search_result"||result.has_more!==false||
    !Array.isArray(result.data)||result.data.length!==1||
    !matches(result.data[0],row,mode))throw unavailable();
  const id=result.data[0].id,customer=await stripe.customer(id);
  if(!matches(customer,row,mode,id))throw unavailable();
  return customer;
}
