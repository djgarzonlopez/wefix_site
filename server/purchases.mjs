// Account- and mode-scoped commerce service.
import {randomUUID} from "node:crypto";
import {paidSession} from "./stripe.mjs";
const error=(status)=>Object.assign(new Error("Purchase could not be completed"),{status});
export function purchases(pool,stripe,config,allocate,provision,origin,observe=()=>{}){
  const scope=[config.account,config.mode];
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  async function owned(id,user){
    if(typeof id!=="string"||!uuid.test(id))throw error(404);
    const p=(await pool.query("SELECT * FROM wefix_purchases WHERE id=$1 AND user_id=$2 AND subject=$3 AND stripe_account=$4 AND stripe_mode=$5",
      [id,user.id,user.subject,...scope])).rows[0];
    if(!p)throw error(404);
    return p;
  }
  async function customerFor(p,user){
    // Legacy purchases must retain the exact original Checkout Session
    // parameters, including when a provider create response was lost.
    if(!p.customer_identity_required)return p;
    if(p.stripe_customer_id)return p;
    if(p.session_id)throw error(409);
    await pool.query(`INSERT INTO wefix_stripe_customers(user_id,subject,stripe_account,stripe_mode,reference,email)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,stripe_account,stripe_mode) DO NOTHING`,
      [user.id,user.subject,...scope,randomUUID(),p.email]);
    const row=(await pool.query("SELECT * FROM wefix_stripe_customers WHERE user_id=$1 AND stripe_account=$2 AND stripe_mode=$3",[user.id,...scope])).rows[0];
    if(!row||row.subject!==user.subject)throw error(409);
    // Never recreate an ambiguously provisioned customer after the provider's
    // idempotency retention window. A verified existing ID can be reused.
    if(!row.customer_id&&Date.now()-new Date(row.created_at).getTime()>=23*3600000)throw error(409);
    const customer=row.customer_id?await stripe.customer(row.customer_id):await stripe.createCustomer(row);
    if(!/^cus_[A-Za-z0-9]+$/.test(customer?.id||"")||customer.deleted||
      customer.livemode!==(config.mode==="live")||customer.metadata?.wefix_customer_ref!==row.reference||
      (row.customer_id&&row.customer_id!==customer.id))throw error(409);
    const saved=await pool.query("UPDATE wefix_stripe_customers SET customer_id=$5 WHERE user_id=$1 AND subject=$2 AND stripe_account=$3 AND stripe_mode=$4 AND (customer_id IS NULL OR customer_id=$5)",[user.id,user.subject,...scope,customer.id]);
    if(saved.rowCount!==1)throw error(409);
    const attached=await pool.query("UPDATE wefix_purchases SET stripe_customer_id=$2 WHERE id=$1 AND state='pending' AND customer_identity_required AND session_id IS NULL AND (stripe_customer_id IS NULL OR stripe_customer_id=$2)",[p.id,customer.id]);
    if(attached.rowCount!==1){
      // Another request may already have attached this customer and session.
      const current=await owned(p.id,user);
      if(current.state!=="pending"||current.stripe_customer_id!==customer.id)throw error(409);
      return current;
    }
    return {...p,stripe_customer_id:customer.id};
  }
  async function start(user,packageId,id){
    if(typeof id!=="string"||!uuid.test(id))throw error(400);
    const pkg=config.packages.find(p=>p.id===packageId);if(!pkg)throw error(400);
    const conn=await pool.connect();
    try{
      await conn.query("BEGIN");
      await conn.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["wefix-account:"+user.id]);
      if((await conn.query("SELECT 1 FROM wefix_account_deletions WHERE user_id=$1",[user.id])).rowCount)throw error(409);
      if((await conn.query("SELECT 1 FROM wefix_purchases WHERE user_id=$1 AND stripe_account=$2 AND stripe_mode=$3 AND state IN (\'pending\',\'paid\') AND id<>$4 LIMIT 1",[user.id,...scope,id])).rowCount)throw error(409);
      // Bound provider-facing attempts across tabs and replicas, including retries.
      const limit=await conn.query(`INSERT INTO wefix_checkout_limits(user_id,stripe_account,stripe_mode,window_start,attempts)
        VALUES($1,$2,$3,date_trunc('minute',now()),1)
        ON CONFLICT(user_id,stripe_account,stripe_mode) DO UPDATE SET
          attempts=CASE WHEN wefix_checkout_limits.window_start<=now()-interval '1 minute' THEN 1 ELSE wefix_checkout_limits.attempts+1 END,
          window_start=CASE WHEN wefix_checkout_limits.window_start<=now()-interval '1 minute' THEN date_trunc('minute',now()) ELSE wefix_checkout_limits.window_start END
        WHERE wefix_checkout_limits.window_start<=now()-interval '1 minute' OR wefix_checkout_limits.attempts<10
        RETURNING attempts`,[user.id,...scope]);
      if(limit.rowCount!==1)throw error(429);
      await conn.query("INSERT INTO wefix_purchases(id,user_id,subject,email,package_id,price_id,credits,amount,currency,stripe_account,stripe_mode,customer_identity_required) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true) ON CONFLICT(id) DO NOTHING",
      [id,user.id,user.subject,user.email,pkg.id,pkg.price,pkg.credits,pkg.amount,pkg.currency,...scope]);
      await conn.query("COMMIT");
    }catch(err){await conn.query("ROLLBACK");throw err;}finally{conn.release();}
    let p=await owned(id,user);
    if(p.package_id!==pkg.id||p.price_id!==pkg.price||p.amount!==pkg.amount||p.currency!==pkg.currency||p.credits!==pkg.credits||p.state!=="pending")throw error(409);
    await stripe.account();await stripe.price(pkg);
    await provision(user);
    // Never reissue a lost create request beyond Stripe's idempotency window.
    if(!p.session_id&&Date.now()-new Date(p.created_at).getTime()>23*3600000)throw error(409);
    p=await customerFor(p,user);
    const s=p.session_id?await stripe.session(p.session_id):await stripe.create(p,origin);
    if(!/^cs_(test|live)_[A-Za-z0-9]+$/.test(s.id||"")||!s.id.startsWith("cs_"+config.mode+"_")||
      s.client_reference_id!==p.id||s.metadata?.wefix_purchase_id!==p.id||s.mode!=="payment"||
      s.livemode!==(config.mode==="live")||s.amount_total!==p.amount||s.currency!==p.currency||
      (p.stripe_customer_id&&s.customer!==p.stripe_customer_id)||s.payment_status!=="unpaid"||
      s.status!=="open"||typeof s.client_secret!=="string")throw error(409);
    const updated=await pool.query("UPDATE wefix_purchases SET session_id=$2,updated_at=now() WHERE id=$1 AND state='pending' AND (session_id IS NULL OR session_id=$2)",[p.id,s.id]);
    if(updated.rowCount!==1)throw error(409);
    return {id:p.id,sessionId:s.id,clientSecret:s.client_secret,publishableKey:config.publishable,amount:p.amount,currency:p.currency,credits:p.credits};
  }
  async function reconcile(sessionId,owner=null,expectedId=null){
    if(typeof sessionId!=="string"||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId))throw error(400);
    await stripe.account();
    const s=await stripe.session(sessionId);
    const id=s.metadata?.wefix_purchase_id;
    if(typeof id!=="string"||!uuid.test(id))return false;
    if(expectedId!==null&&id!==expectedId)throw error(409);
    const p=(await pool.query("SELECT * FROM wefix_purchases WHERE id=$1 AND stripe_account=$2 AND stripe_mode=$3",[id,...scope])).rows[0];
    if(!p)return false;
    if(owner&&(p.user_id!==owner.id||p.subject!==owner.subject))throw error(404);
    if(s.id!==sessionId||p.session_id&&p.session_id!==sessionId)throw error(409);
    if(s.status==="expired"&&s.payment_status==="unpaid"){
      if(s.mode!=="payment"||s.livemode!==(config.mode==="live")||s.client_reference_id!==p.id||
        s.amount_total!==p.amount||s.currency!==p.currency||(p.stripe_customer_id&&s.customer!==p.stripe_customer_id))throw error(409);
      await pool.query("UPDATE wefix_purchases SET state='expired',updated_at=now() WHERE id=$1 AND state='pending' AND session_id=$2",[p.id,sessionId]);
      return false;
    }
    if(s.status!=="complete"||s.payment_status!=="paid")return false;
    const items=await stripe.items(sessionId);
    if(!paidSession({...p,session_id:sessionId},s,items,config.mode))throw error(409);
    const r=await pool.query("UPDATE wefix_purchases SET session_id=$2,payment_intent=$3,state='paid',paid_verified_at=coalesce(paid_verified_at,now()),updated_at=now(),next_attempt_at=now() WHERE id=$1 AND state='pending' AND (session_id IS NULL OR session_id=$2)",[p.id,sessionId,s.payment_intent]);
    return r.rowCount===1||["paid","fulfilled","review"].includes(p.state);
  }
  function publicPurchase(p){
    return {id:p.id,packageId:p.package_id,credits:p.credits,amount:p.amount,currency:p.currency,state:p.state,createdAt:p.created_at};
  }
  async function status(id,user){
    const p=await owned(id,user);
    return publicPurchase(p);
  }
  async function returnStatus(sessionId,user){
    if(typeof sessionId!=="string"||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(sessionId)||sessionId.length>255)throw error(404);
    // Resolve ownership before making any provider request. A foreign or
    // unknown session must never become an oracle or trigger reconciliation.
    const p=(await pool.query("SELECT * FROM wefix_purchases WHERE session_id=$1 AND user_id=$2 AND subject=$3 AND stripe_account=$4 AND stripe_mode=$5",
      [sessionId,user.id,user.subject,...scope])).rows[0];
    if(!p)throw error(404);
    await reconcile(sessionId,user);
    return status(p.id,user);
  }
  async function outstanding(user){
    const p=(await pool.query("SELECT * FROM wefix_purchases WHERE user_id=$1 AND subject=$2 AND stripe_account=$3 AND stripe_mode=$4 AND state IN ('pending','paid') ORDER BY created_at DESC LIMIT 1",[user.id,user.subject,...scope])).rows[0];
    if(!p)return null;
    return publicPurchase(p);
  }
  async function recover(id,user){
    const p=await owned(id,user);
    if(p.state!=="pending")return {...publicPurchase(p),resumable:false};
    if(!p.session_id)return {...publicPurchase(p),resumable:Date.now()-new Date(p.created_at).getTime()<23*3600000};
    await reconcile(p.session_id,user,p.id);
    const current=await owned(id,user);
    if(current.state!=="pending")return {...publicPurchase(current),resumable:false};
    const s=await stripe.session(current.session_id);
    const valid=s.id===current.session_id&&s.livemode===(config.mode==="live")&&s.mode==="payment"&&s.client_reference_id===current.id&&s.metadata?.wefix_purchase_id===current.id&&s.amount_total===current.amount&&s.currency===current.currency&&(!current.stripe_customer_id||s.customer===current.stripe_customer_id);
    return {...publicPurchase(current),resumable:valid&&s.status==="open"&&s.payment_status==="unpaid"&&typeof s.client_secret==="string"};
  }
  async function history(user){
    const result=await pool.query("SELECT * FROM wefix_purchases WHERE user_id=$1 AND subject=$2 AND stripe_account=$3 AND stripe_mode=$4 ORDER BY created_at DESC,id DESC LIMIT 50",
      [user.id,user.subject,...scope]);
    return result.rows.map(publicPurchase);
  }
  async function receipt(id,user){
    const p=await owned(id,user);
    if(!["paid","fulfilled"].includes(p.state)||!/^pi_[A-Za-z0-9]+$/.test(p.payment_intent||""))throw error(404);
    await stripe.account();
    const intent=await stripe.paymentIntent(p.payment_intent),charge=intent?.latest_charge;
    if(intent?.id!==p.payment_intent||intent.status!=="succeeded"||intent.livemode!==(config.mode==="live")||
      intent.metadata?.wefix_purchase_id!==p.id||intent.amount_received!==p.amount||intent.currency!==p.currency||
      !charge||charge.payment_intent!==p.payment_intent||charge.paid!==true||charge.status!=="succeeded"||
      charge.amount!==p.amount||charge.currency!==p.currency||charge.livemode!==(config.mode==="live"))throw error(409);
    let url;
    try{url=new URL(charge.receipt_url);}catch{throw error(404);}
    if(url.origin!=="https://pay.stripe.com"||url.username||url.password||!url.pathname.startsWith("/receipts/")||url.href.length>4096)throw error(404);
    return {url:url.href};
  }
  async function riskEvent(event){
    const object=event.data.object, intentId=object.payment_intent;
    if(typeof intentId!=="string"||!/^pi_[A-Za-z0-9]+$/.test(intentId))throw error(400);
    await stripe.account();
    const intent=await stripe.paymentIntent(intentId),charge=intent?.latest_charge;
    const id=intent?.metadata?.wefix_purchase_id;
    if(typeof id!=="string"||!uuid.test(id))return false;
    const p=(await pool.query("SELECT * FROM wefix_purchases WHERE id=$1 AND stripe_account=$2 AND stripe_mode=$3",[id,...scope])).rows[0];
    if(!p)return false;
    if(intent.id!==intentId||intent.livemode!==(config.mode==="live")||intent.status!=="succeeded"||
      intent.amount_received!==p.amount||intent.currency!==p.currency||(p.payment_intent&&p.payment_intent!==intentId)||
      !charge||charge.payment_intent!==intentId||charge.livemode!==(config.mode==="live")||charge.paid!==true||
      charge.amount!==p.amount||charge.currency!==p.currency||
      !Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||charge.amount_refunded>p.amount||
      typeof charge.disputed!=="boolean")throw error(409);
    const chargeId=event.type==="charge.refunded"?object.id:object.charge;
    if(charge.id!==chargeId||!/^ch_[A-Za-z0-9]+$/.test(chargeId||""))throw error(409);
    // Keep an append-only, minimal receipt; do not retain raw event bodies,
    // refund reasons, customer data or evidence submitted to Stripe.
    // Even a closed dispute or failed refund stays on review until an
    // approved policy explicitly releases it. No automatic credit reversal.
    await pool.query(`WITH recorded AS (
      INSERT INTO wefix_payment_risk_events(stripe_account,stripe_mode,event_id,purchase_id,payment_intent,event_type,refund_minor,disputed)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING RETURNING purchase_id
    ) UPDATE wefix_purchases SET state='review',payment_intent=$5,updated_at=now()
      WHERE id IN (SELECT purchase_id FROM recorded) AND state IN ('pending','paid','fulfilled','review')
      AND (payment_intent IS NULL OR payment_intent=$5)`,
      [...scope,event.id,p.id,intentId,event.type,charge.amount_refunded,charge.disputed]);
    return true;
  }
  async function webhook(event){
    if(event.livemode!==(config.mode==="live")||(event.account&&event.account!==config.account))throw error(400);
    if(["charge.refunded","refund.created","refund.updated","refund.failed","charge.dispute.created","charge.dispute.updated","charge.dispute.closed","charge.dispute.funds_withdrawn","charge.dispute.funds_reinstated"].includes(event.type))return riskEvent(event);
    if(!["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired"].includes(event.type))return false;
    return reconcile(event.data.object.id);
  }
  async function reconcilePendingOne(){
    // Never create a checkout in the background. Only recover sessions
    // already persisted by checkout creation; lost-create cases remain
    // recoverable through the original idempotency key or signed webhook.
    const p=(await pool.query(`WITH candidate AS (
      SELECT id FROM wefix_purchases WHERE state='pending' AND session_id IS NOT NULL
        AND stripe_account=$1 AND stripe_mode=$2 AND reconcile_after<=now()
      ORDER BY reconcile_after,id FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE wefix_purchases p SET reconcile_after=now()+interval '2 minutes',reconcile_attempts=reconcile_attempts+1
      FROM candidate WHERE p.id=candidate.id RETURNING p.id,p.session_id,p.reconcile_attempts`,scope)).rows[0];
    if(!p)return false;
    try{
      await reconcile(p.session_id,null,p.id);
      observe("reconciliation","success");
      await pool.query("UPDATE wefix_purchases SET reconcile_after=now()+interval '2 minutes' WHERE id=$1 AND state='pending' AND reconcile_attempts=$2",[p.id,p.reconcile_attempts]);
    }catch{
      observe("reconciliation","retry");
      await pool.query("UPDATE wefix_purchases SET reconcile_after=now()+interval '5 minutes' WHERE id=$1 AND state='pending' AND reconcile_attempts=$2",[p.id,p.reconcile_attempts]);
    }
    return true;
  }
  async function retryOne(){
    // Durable lease; a crash or expired lease can cause another delivery, but
    // mAIstudio's purchase UUID makes the grant exactly-once.
    const p=(await pool.query(`WITH candidate AS (
      SELECT id FROM wefix_purchases WHERE state='paid' AND stripe_account=$1 AND stripe_mode=$2 AND next_attempt_at<=now()
      ORDER BY next_attempt_at FOR UPDATE SKIP LOCKED LIMIT 1
    ) UPDATE wefix_purchases p SET next_attempt_at=now()+interval '2 minutes',attempts=attempts+1
      FROM candidate WHERE p.id=candidate.id RETURNING p.*`,scope)).rows[0];
    if(!p)return false;
    try{
      // Re-read the provider's current charge before dispatching an allocation.
      // A refund/dispute can still race the remote call: do not claim atomic
      // exclusion across Stripe and mAIstudio; retain review for reconciliation.
      await stripe.account();
      const intent=await stripe.paymentIntent(p.payment_intent),charge=intent?.latest_charge;
      if(intent?.id!==p.payment_intent||intent.status!=="succeeded"||intent.livemode!==(config.mode==="live")||
        intent.metadata?.wefix_purchase_id!==p.id||intent.amount_received!==p.amount||intent.currency!==p.currency||
        !charge||charge.payment_intent!==p.payment_intent||charge.paid!==true||charge.status!=="succeeded"||
        charge.amount!==p.amount||charge.currency!==p.currency||charge.livemode!==(config.mode==="live")||
        !Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||charge.amount_refunded>p.amount||
        typeof charge.disputed!=="boolean")throw error(409);
      if(charge.amount_refunded>0||charge.disputed){
        observe("fulfilment","review");
        await pool.query("UPDATE wefix_purchases SET state='review',updated_at=now() WHERE id=$1 AND state='paid' AND attempts=$2",[p.id,p.attempts]);
        return true;
      }
      const current=await pool.query("SELECT 1 FROM wefix_purchases WHERE id=$1 AND state='paid' AND attempts=$2",[p.id,p.attempts]);
      if(current.rowCount!==1)return true;
      const state=await allocate(p);
      if(!["granted","reversed"].includes(state))throw new Error("Unexpected receipt");
      await pool.query("UPDATE wefix_purchases SET state=$2,updated_at=now() WHERE id=$1 AND state='paid' AND attempts=$3",[p.id,state==="granted"?"fulfilled":"review",p.attempts]);
      observe("fulfilment",state==="granted"?"success":"review");
    }catch{
      observe("fulfilment","retry");
      await pool.query("UPDATE wefix_purchases SET next_attempt_at=now()+interval '5 minutes',updated_at=now() WHERE id=$1 AND state='paid' AND attempts=$2",[p.id,p.attempts]);
    }
    return true;
  }
  return {start,owned,status,returnStatus,outstanding,recover,history,receipt,reconcile,webhook,reconcilePendingOne,retryOne,newPurchaseId:randomUUID};
}
