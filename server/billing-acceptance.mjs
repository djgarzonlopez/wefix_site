// Operator-only, read-only acceptance evidence. No HTTP endpoint or mutation.
import {pathToFileURL} from "node:url";
import {paymentConfig,stripeClient,paidSession} from "./stripe.mjs";
import {checkoutMatches,findUnboundCheckout} from "./checkout-recovery.mjs";
import {inspectPaymentRisk} from "./payment-risk.mjs";

import {TEST_ACCOUNT,requireTestAccount,inspectQueues,inspectEvent,validEventReference} from "./billing-operations.mjs";
export {TEST_ACCOUNT};
const fail=()=>Error("Test payment evidence unavailable");
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function scope(config){
  requireTestAccount(config);
}
export async function inspectCatalogue(stripe,config){
  scope(config);
  await stripe.account();
  for(const pkg of config.packages)await stripe.price(pkg);
  return {mode:"test",account:TEST_ACCOUNT,packages:config.packages.map(({id,amount,currency,credits})=>({id,amount,currency,credits})),providerPricesVerified:true};
}
export async function inspectPurchase(pool,stripe,config,id){
  scope(config);
  if(typeof id!=="string"||!uuid.test(id)||id==="00000000-0000-0000-0000-000000000000")throw fail();
  // One statement observes the local purchase and receipt together; no
  // customer data or provider identifiers are included in the output.
  const p=(await pool.query(`SELECT p.id,p.state,p.amount,p.currency,p.credits,p.price_id,
    p.session_id,p.payment_intent,p.stripe_customer_id,p.created_at,p.paid_verified_at,
    p.session_tracking_required,p.session_create_started_at,p.risk_checked_at,
    now() AS observed_at,
    (SELECT count(*)::int FROM wefix_sandbox_credit_receipts r WHERE r.purchase_id=p.id) AS receipt_count,
    EXISTS(SELECT 1 FROM wefix_sandbox_credit_receipts r WHERE r.purchase_id=p.id AND r.user_id=p.user_id AND r.subject=p.subject AND r.credits=p.credits) AS receipt_matches,
    (SELECT count(*)::int FROM wefix_payment_risk_events e WHERE e.purchase_id=p.id AND e.stripe_account=p.stripe_account AND e.stripe_mode=p.stripe_mode) AS risk_events,
    (SELECT count(*)::int FROM wefix_payment_risk_observations o WHERE o.purchase_id=p.id) AS risk_observations
    FROM wefix_purchases p WHERE p.id=$1 AND p.stripe_account=$2 AND p.stripe_mode='test'`,[id,TEST_ACCOUNT])).rows[0];
  if(!p||p.id!==id||!["pending","paid","fulfilled","review","expired"].includes(p.state)||
    !Number.isSafeInteger(p.amount)||p.amount<1||!Number.isSafeInteger(p.credits)||p.credits<1||! /^[a-z]{3}$/.test(p.currency)||
    ![0,1].includes(p.receipt_count)||typeof p.receipt_matches!=="boolean"||
    ![p.risk_events,p.risk_observations].every(n=>Number.isSafeInteger(n)&&n>=0))throw fail();
  await stripe.account();
  let provider=null,binding="unresolved",paymentProof=false,risk=null;
  if(p.session_id){
    if(!/^cs_test_[A-Za-z0-9]+$/.test(p.session_id)||p.session_id.length>255)throw fail();
    provider=await stripe.session(p.session_id);binding="persisted";
  }else if(p.session_tracking_required===true&&!p.session_create_started_at){
    binding="never_started";
  }else if(p.stripe_customer_id){
    provider=await findUnboundCheckout(stripe,p,"test");
    if(provider)binding="discovered_read_only";
  }
  if(provider){
    if(!checkoutMatches(p,provider,"test")||!["open","complete","expired"].includes(provider.status)||
      !["paid","unpaid","no_payment_required"].includes(provider.payment_status))throw fail();
    if(provider.status==="complete"&&provider.payment_status==="paid"){
      const items=await stripe.items(provider.id);
      if(!paidSession({...p,session_id:provider.id},provider,items,"test")||
        (p.payment_intent&&p.payment_intent!==provider.payment_intent))throw fail();
      paymentProof=true;
      const evidence=await inspectPaymentRisk(stripe,config,{...p,payment_intent:provider.payment_intent});
      risk={refundSeen:evidence.refundSeen,refundMinor:evidence.refundMinor,disputeSeen:evidence.disputeSeen};
    }
  }
  // The local snapshot precedes the provider observation. A concurrent
  // webhook can change state between reads. Never repair state here.
  const inconsistencies=[];
  if(p.receipt_count===1&&!p.receipt_matches)inconsistencies.push("receipt_mismatch");
  if(p.state==="fulfilled"&&(!p.receipt_matches||!paymentProof))inconsistencies.push("fulfilment_unverified");
  if(p.state==="paid"&&!paymentProof)inconsistencies.push("payment_unverified");
  if(["pending","expired"].includes(p.state)&&p.receipt_count!==0)inconsistencies.push("unexpected_receipt");
  if(p.state==="expired"&&binding!=="never_started"&&!(provider?.status==="expired"&&provider.payment_status==="unpaid"))inconsistencies.push("expiry_unverified");
  if(p.state==="expired"&&paymentProof)inconsistencies.push("expired_payment_conflict");
  if(risk&&(risk.refundSeen||risk.disputeSeen)&&p.state!=="review")inconsistencies.push("risk_not_yet_held");
  return {mode:"test",account:TEST_ACCOUNT,purchaseId:id,localObservedAt:p.observed_at,providerObservedAt:new Date().toISOString(),
    state:p.state,amountMinor:p.amount,currency:p.currency,syntheticCredits:p.credits,
    binding,providerSessionState:provider?.status??null,providerPaymentState:provider?.payment_status??null,paymentProof,
    paidVerifiedAt:p.paid_verified_at,riskCheckedAt:p.risk_checked_at,receiptCount:p.receipt_count,receiptMatches:p.receipt_matches,
    riskEvents:p.risk_events,riskObservations:p.risk_observations,risk,inconsistencies};
}
async function main(args){
  let pool;
  try{
    const event=args.length===2&&args[0]==="--event"&&validEventReference(args[1]);
    if(!event&&!(args.length===1&&(["--catalogue","--queues"].includes(args[0])||uuid.test(args[0]))))throw fail();
    const config=paymentConfig();scope(config);
    const stripe=stripeClient(config);
    let result;
    if(args[0]==="--catalogue")result=await inspectCatalogue(stripe,config);
    else{
      if(!process.env.DATABASE_URL)throw fail();
      const {default:pg}=await import("pg");
      pool=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:3000,statement_timeout:5000,query_timeout:6000,options:"-c default_transaction_read_only=on"});
      if(event)result=await inspectEvent(pool,config,args[1]);
      else if(args[0]==="--queues")result=await inspectQueues(pool,config);
      else result=await inspectPurchase(pool,stripe,config,args[0]);
    }
    console.log(JSON.stringify(result,null,2));
    if(result.inconsistencies?.length||(event&&(!result.admitted||!result.processed)))process.exitCode=2;
  }catch{console.error("Test payment evidence unavailable; verify arguments, test account, database and provider read permissions.");process.exitCode=1;}
  finally{if(pool)await pool.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv.slice(2));
