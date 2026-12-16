// Only signed, allowlisted snapshot event references are retained. The
// processor fetches authoritative Stripe state; the inbox holds no raw payload.
const checkoutTypes=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired"]);
const riskTypes=new Set(["charge.refunded","refund.created","refund.updated","refund.failed","charge.dispute.created","charge.dispute.updated","charge.dispute.closed","charge.dispute.funds_withdrawn","charge.dispute.funds_reinstated"]);
const bad=(status=400)=>Object.assign(Error("Stripe event admission failed"),{status});
const valid=(value,prefix)=>typeof value==="string"&&value.length<=255&&new RegExp("^"+prefix+"_[A-Za-z0-9]+$").exec(value)?.[0]===value;

export function normalizeStripeEvent(event,config){
  if(!["test","live"].includes(config?.mode)||!valid(config.account,"acct")||
    !valid(event?.id,"evt")||event.livemode!==(config.mode==="live")||
    (event.account!=null&&event.account!==config.account))throw bad();
  if(!checkoutTypes.has(event.type)&&!riskTypes.has(event.type))return null;
  const object=event.data?.object;
  if(!object||typeof object!=="object"||Array.isArray(object))throw bad();
  if(checkoutTypes.has(event.type)){
    if(!valid(object.id,"cs_"+config.mode))throw bad();
    return {id:event.id,type:event.type,objectId:object.id,chargeId:null,intentId:null};
  }
  const prefix=event.type==="charge.refunded"?"ch":event.type.startsWith("refund.")?"re":"du";
  const chargeId=event.type==="charge.refunded"?object.id:object.charge??null;
  const intentId=object.payment_intent??null;
  if(!valid(object.id,prefix)||(chargeId===null?!event.type.startsWith("refund."):!valid(chargeId,"ch"))||
    (intentId!==null&&!valid(intentId,"pi")))throw bad();
  return {id:event.id,type:event.type,objectId:object.id,chargeId,intentId};
}
function eventFromRow(r,config){
  const object={id:r.object_id};
  if(!checkoutTypes.has(r.event_type)){object.charge=r.charge_id;object.payment_intent=r.payment_intent;}
  return {id:r.event_id,type:r.event_type,livemode:config.mode==="live",account:config.account,data:{object}};
}
export function stripeEventInbox(pool,config,process,observe=()=>{}){
  const scope=[config.account,config.mode];
  return {
    async enqueue(event){
      const e=normalizeStripeEvent(event,config);
      if(!e)return false;
      const args=[...scope,e.id,e.type,e.objectId,e.chargeId,e.intentId];
      const saved=await pool.query(`INSERT INTO wefix_stripe_events(stripe_account,stripe_mode,event_id,event_type,object_id,charge_id,payment_intent)
        VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(stripe_account,stripe_mode,event_id) DO NOTHING RETURNING event_id`,args);
      if(saved.rowCount===1)return true;
      // Concurrent duplicate deliveries are safe. The same signed event ID
      // must not be allowed to replace a different stored event reference.
      const prior=await pool.query(`SELECT 1 FROM wefix_stripe_events WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3
        AND event_type=$4 AND object_id=$5 AND charge_id IS NOT DISTINCT FROM $6::text AND payment_intent IS NOT DISTINCT FROM $7::text`,args);
      if(prior.rowCount!==1)throw bad(409);
      return false;
    },
    async retryOne(){
      const r=(await pool.query(`WITH candidate AS (
        SELECT stripe_account,stripe_mode,event_id FROM wefix_stripe_events
        WHERE stripe_account=$1 AND stripe_mode=$2 AND processed_at IS NULL AND next_attempt_at<=now()
        ORDER BY next_attempt_at,received_at,event_id FOR UPDATE SKIP LOCKED LIMIT 1
      ) UPDATE wefix_stripe_events e SET next_attempt_at=now()+interval '2 minutes',attempts=e.attempts+1
        FROM candidate c WHERE e.stripe_account=c.stripe_account AND e.stripe_mode=c.stripe_mode AND e.event_id=c.event_id
        RETURNING e.*`,scope)).rows[0];
      if(!r)return false;
      try{
        const event=eventFromRow(r,config);
        if(!normalizeStripeEvent(event,config))throw bad();
        await process(event);
        // Processing can be delivered again after a crash. Both payment
        // reconciliation and risk-event recording are already idempotent.
        const done=await pool.query(`UPDATE wefix_stripe_events SET processed_at=now()
          WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3 AND processed_at IS NULL AND attempts=$4`,[...scope,r.event_id,r.attempts]);
        if(done.rowCount===1)observe("webhook_processing","success");
      }catch{
        const retry=await pool.query(`UPDATE wefix_stripe_events SET next_attempt_at=now()+CASE
          WHEN attempts<=3 THEN interval '5 minutes' WHEN attempts<=6 THEN interval '15 minutes' ELSE interval '1 hour' END
          WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3 AND processed_at IS NULL AND attempts=$4`,[...scope,r.event_id,r.attempts]);
        if(retry.rowCount===1)observe("webhook_processing","retry");
      }
      return true;
    }
  };
}
