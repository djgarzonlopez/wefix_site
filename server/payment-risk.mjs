// Provider-authoritative risk checks. No refund, dispute mutation or credit
// reversal is permitted here. Record only the minimum evidence of a hold.
const invalid=()=>Object.assign(Error("Payment risk evidence unavailable"),{status:409});
const providerId=(value,prefix)=>typeof value==="string"&&value.length<=255&&new RegExp("^"+prefix+"_[A-Za-z0-9]+$").exec(value)?.[0]===value;
function first(list){
  if(list?.object!=="list"||!Array.isArray(list.data)||list.data.length>1||typeof list.has_more!=="boolean"||
    (list.has_more&&list.data.length===0)||(list.data.length===1&&(!list.data[0]||typeof list.data[0]!=="object"||Array.isArray(list.data[0]))))throw invalid();
  return list.data[0]??null;
}
export async function inspectPaymentRisk(stripe,config,p){
  if(!providerId(p.payment_intent,"pi"))throw invalid();
  await stripe.account();
  const intent=await stripe.paymentIntent(p.payment_intent),charge=intent?.latest_charge;
  if(intent?.id!==p.payment_intent||intent.status!=="succeeded"||intent.livemode!==(config.mode==="live")||
    intent.metadata?.wefix_purchase_id!==p.id||intent.amount_received!==p.amount||intent.currency!==p.currency||
    (p.stripe_customer_id&&intent.customer!==p.stripe_customer_id)||
    !charge||!providerId(charge.id,"ch")||charge.payment_intent!==p.payment_intent||charge.paid!==true||charge.status!=="succeeded"||
    charge.amount!==p.amount||charge.currency!==p.currency||charge.livemode!==(config.mode==="live")||
    !Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||charge.amount_refunded>p.amount||
    typeof charge.disputed!=="boolean")throw invalid();
  const evidence={refundMinor:charge.amount_refunded,refundSeen:charge.amount_refunded>0,disputeSeen:charge.disputed,refundId:null,disputeId:null};
  // Positive charge evidence is sufficient to hold immediately. Otherwise
  // check the historical object lists, including closed disputes and refunds
  // that failed, were cancelled or are pending. They are still review cases.
  if(!evidence.refundSeen&&!evidence.disputeSeen){
    const [refunds,disputes]=await Promise.all([stripe.refundsForCharge(charge.id),stripe.disputesForCharge(charge.id)]);
    const refund=first(refunds),dispute=first(disputes);
    if(refund){
      if(!providerId(refund.id,"re")||refund.charge!==charge.id||(refund.payment_intent!==null&&refund.payment_intent!==p.payment_intent)||
        refund.currency!==p.currency||!Number.isSafeInteger(refund.amount)||refund.amount<=0||refund.amount>p.amount)throw invalid();
      evidence.refundSeen=true;evidence.refundId=refund.id;
    }
    if(dispute){
      if(!providerId(dispute.id,"du")||dispute.charge!==charge.id||
        (dispute.payment_intent!==null&&dispute.payment_intent!==p.payment_intent)||
        dispute.livemode!==(config.mode==="live"))throw invalid();
      evidence.disputeSeen=true;evidence.disputeId=dispute.id;
    }
  }
  return evidence;
}
export async function holdPaymentRisk(pool,p,config,evidence,source){
  if(!evidence.refundSeen&&!evidence.disputeSeen)throw invalid();
  if(!["fulfilment","scheduled"].includes(source))throw invalid();
  const predicate=source==="fulfilment"?"state='paid' AND attempts=$5":"state='fulfilled' AND risk_attempts=$5";
  const lease=source==="fulfilment"?p.attempts:p.risk_attempts;
  // State transition and minimal observation are one statement. A concurrent
  // webhook or expired lease can win; never overwrite a settled review.
  const result=await pool.query(`WITH held AS (
    UPDATE wefix_purchases SET state='review',risk_checked_at=now(),updated_at=now()
    WHERE id=$1 AND stripe_account=$2 AND stripe_mode=$3 AND payment_intent=$4 AND ${predicate}
    RETURNING id
  ) INSERT INTO wefix_payment_risk_observations(purchase_id,source,lease_attempt,refund_minor,refund_seen,dispute_seen,refund_id,dispute_id)
    SELECT id,$6,$5,$7,$8,$9,$10,$11 FROM held
    ON CONFLICT(purchase_id,source,lease_attempt) DO NOTHING RETURNING purchase_id`,
    [p.id,config.account,config.mode,p.payment_intent,lease,source,evidence.refundMinor,evidence.refundSeen,evidence.disputeSeen,evidence.refundId,evidence.disputeId]);
  return result.rowCount===1;
}
export function riskReconciler(pool,stripe,config,observe=()=>{}){
  const scope=[config.account,config.mode];
  return async function reconcileRiskOne(){
    // Only fulfilled purchases need independent scheduled checks. Paid rows
    // are verified immediately before allocation by the fulfilment queue.
    const p=(await pool.query(`WITH candidate AS (
      SELECT id FROM wefix_purchases WHERE state='fulfilled' AND payment_intent IS NOT NULL
      AND stripe_account=$1 AND stripe_mode=$2 AND risk_check_after<=now()
      ORDER BY risk_check_after,id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE wefix_purchases p SET risk_check_after=now()+interval '2 minutes',risk_attempts=risk_attempts+1
      FROM candidate WHERE p.id=candidate.id RETURNING p.*`,scope)).rows[0];
    if(!p)return false;
    try{
      const evidence=await inspectPaymentRisk(stripe,config,p);
      if(evidence.refundSeen||evidence.disputeSeen){
        if(await holdPaymentRisk(pool,p,config,evidence,"scheduled"))observe("risk_reconciliation","review");
      }else{
        const result=await pool.query("UPDATE wefix_purchases SET risk_checked_at=now(),risk_check_after=now()+interval '1 day' WHERE id=$1 AND stripe_account=$2 AND stripe_mode=$3 AND state='fulfilled' AND risk_attempts=$4",[p.id,...scope,p.risk_attempts]);
        if(result.rowCount===1)observe("risk_reconciliation","success");
      }
    }catch{
      await pool.query("UPDATE wefix_purchases SET risk_check_after=now()+interval '5 minutes' WHERE id=$1 AND stripe_account=$2 AND stripe_mode=$3 AND state='fulfilled' AND risk_attempts=$4",[p.id,...scope,p.risk_attempts]);
      observe("risk_reconciliation","retry");
    }
    return true;
  };
}
