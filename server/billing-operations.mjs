// Operator-only database evidence for the dedicated WeFix test account.
// No network calls, repair operations, raw provider identifiers or PII.
export const TEST_ACCOUNT="acct_1UmxSAPYrEcG2Oxt";
const fail=()=>Error("Test billing operations evidence unavailable");
const states=["pending","paid","fulfilled","review","expired"];
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const eventId=/^evt_[A-Za-z0-9]+$/;
const eventTypes=new Set(["checkout.session.completed","checkout.session.async_payment_succeeded","checkout.session.expired","charge.refunded","refund.created","refund.updated","refund.failed","charge.dispute.created","charge.dispute.updated","charge.dispute.closed","charge.dispute.funds_withdrawn","charge.dispute.funds_reinstated"]);
export function requireTestAccount(config){
  if(config?.mode!=="test"||config.account!==TEST_ACCOUNT)throw fail();
}
function count(value){
  if(!Number.isSafeInteger(value)||value<0)throw fail();
  return value;
}
function timestamp(value,nullable=false){
  if(value===null&&nullable)return null;
  if(!(value instanceof Date)&&typeof value!=="string")throw fail();
  const t=new Date(value);
  if(!Number.isFinite(t.getTime()))throw fail();
  return t.toISOString();
}
function reference(value){
  if(typeof value!=="string"||value.length!==36||!uuid.test(value))throw fail();
  return value;
}
export function validEventReference(value){
  return typeof value==="string"&&value.length<=255&&eventId.exec(value)?.[0]===value;
}
export async function inspectQueues(pool,config){
  requireTestAccount(config);
  // One consistent statement; limit operator examples, not aggregate counts.
  const row=(await pool.query(`
    WITH scoped AS (
      SELECT id,state,created_at,updated_at,paid_verified_at,session_id,
        session_tracking_required,session_create_started_at,attempts,reconcile_attempts,
        next_attempt_at,reconcile_after,risk_checked_at,payment_intent
      FROM wefix_purchases WHERE stripe_account=$1 AND stripe_mode='test'
    ), open AS (
      SELECT id,state,CASE
        WHEN state='paid' THEN coalesce(paid_verified_at,created_at)
        WHEN state='review' THEN updated_at ELSE created_at END AS since,
        CASE WHEN session_id IS NOT NULL THEN 'bound'
          WHEN session_tracking_required AND session_create_started_at IS NULL THEN 'never_started'
          ELSE 'unbound' END AS binding,
        CASE WHEN state='paid' THEN attempts WHEN state='pending' THEN reconcile_attempts ELSE NULL END AS attempts,
        CASE WHEN state='paid' THEN next_attempt_at WHEN state='pending' THEN reconcile_after ELSE NULL END AS next_attempt
      FROM scoped WHERE state IN ('pending','paid','review')
    ), inbox AS (
      SELECT event_type,received_at,next_attempt_at,attempts,processed_at
      FROM wefix_stripe_events WHERE stripe_account=$1 AND stripe_mode='test'
    )
    SELECT now() AS observed_at,
      (SELECT coalesce(jsonb_object_agg(state,n),'{}'::jsonb) FROM
        (SELECT state,count(*)::float8 AS n FROM scoped GROUP BY state) counts) AS purchase_counts,
      (SELECT count(*)::float8 FROM open WHERE state='pending' AND binding='unbound'
        AND since<=now()-interval '23 hours') AS aged_unbound,
      (SELECT count(*)::float8 FROM scoped WHERE state='fulfilled' AND payment_intent IS NOT NULL
        AND coalesce(risk_checked_at,updated_at)+interval '1 day'<=now()) AS risk_due,
      (SELECT coalesce(jsonb_agg(to_jsonb(sample) ORDER BY since,id),'[]'::jsonb)
        FROM (SELECT * FROM open ORDER BY since,id LIMIT 10) sample) AS open_samples,
      (SELECT count(*)::float8 FROM inbox WHERE processed_at IS NULL) AS inbox_pending,
      (SELECT count(*)::float8 FROM inbox WHERE processed_at IS NOT NULL) AS inbox_processed,
      (SELECT count(*)::float8 FROM inbox WHERE processed_at IS NULL AND next_attempt_at<=now()) AS inbox_due,
      (SELECT min(received_at) FROM inbox WHERE processed_at IS NULL) AS inbox_oldest,
      (SELECT coalesce(jsonb_agg(to_jsonb(sample) ORDER BY received_at,event_type),'[]'::jsonb)
        FROM (SELECT event_type,received_at,next_attempt_at,attempts FROM inbox WHERE processed_at IS NULL
          ORDER BY received_at,event_type LIMIT 10) sample) AS inbox_samples
  `,[TEST_ACCOUNT])).rows[0];
  if(!row||!row.purchase_counts||typeof row.purchase_counts!=="object"||Array.isArray(row.purchase_counts)||
    !Object.keys(row.purchase_counts).every(s=>states.includes(s))||
    !Array.isArray(row.open_samples)||row.open_samples.length>10||
    !Array.isArray(row.inbox_samples)||row.inbox_samples.length>10)throw fail();
  const purchaseCounts=Object.fromEntries(states.map(s=>[s,count(row.purchase_counts[s]??0)]));
  const purchases=row.open_samples.map(p=>{
    if(!["pending","paid","review"].includes(p.state)||!["bound","never_started","unbound"].includes(p.binding))throw fail();
    return {purchaseId:reference(p.id),state:p.state,binding:p.binding,since:timestamp(p.since),
      attempts:p.attempts===null?null:count(p.attempts),nextAttemptAt:timestamp(p.next_attempt,true)};
  });
  const events=row.inbox_samples.map(e=>{
    if(!eventTypes.has(e.event_type))throw fail();
    return {eventType:e.event_type,receivedAt:timestamp(e.received_at),nextAttemptAt:timestamp(e.next_attempt_at),attempts:count(e.attempts)};
  });
  return {mode:"test",account:TEST_ACCOUNT,observedAt:timestamp(row.observed_at),
    purchaseCounts,agedUnboundPurchases:count(row.aged_unbound),riskChecksDue:count(row.risk_due),
    oldestUnresolvedPurchases:purchases,inbox:{pending:count(row.inbox_pending),processed:count(row.inbox_processed),
      due:count(row.inbox_due),oldestPendingAt:timestamp(row.inbox_oldest,true),oldestPendingEvents:events}};
}
export async function inspectEvent(pool,config,id){
  requireTestAccount(config);
  if(!validEventReference(id))throw fail();
  // Correlate only within the configured account and mode. Risk receipts
  // can identify a purchase even when the admitted PaymentIntent was null.
  const row=(await pool.query(`
    SELECT e.event_type,e.received_at,e.next_attempt_at,e.attempts,e.processed_at,
      p.id AS purchase_id,p.state AS purchase_state,
      r.purchase_id IS NOT NULL AS risk_recorded,now() AS observed_at
    FROM wefix_stripe_events e
    LEFT JOIN wefix_payment_risk_events r ON r.stripe_account=e.stripe_account AND r.stripe_mode=e.stripe_mode AND r.event_id=e.event_id
    LEFT JOIN wefix_purchases p ON p.stripe_account=e.stripe_account AND p.stripe_mode=e.stripe_mode AND (
      (r.purchase_id IS NOT NULL AND p.id=r.purchase_id) OR
      (r.purchase_id IS NULL AND e.event_type LIKE 'checkout.session.%' AND p.session_id=e.object_id) OR
      (r.purchase_id IS NULL AND e.event_type NOT LIKE 'checkout.session.%' AND e.payment_intent IS NOT NULL AND p.payment_intent=e.payment_intent)
    )
    WHERE e.stripe_account=$1 AND e.stripe_mode='test' AND e.event_id=$2
  `,[TEST_ACCOUNT,id])).rows;
  if(row.length===0)return {mode:"test",account:TEST_ACCOUNT,admitted:false,processed:false};
  if(row.length!==1)throw fail();
  const e=row[0];
  if(!eventTypes.has(e.event_type)||typeof e.risk_recorded!=="boolean"||
    (e.purchase_id===null?e.purchase_state!==null:!states.includes(e.purchase_state)))throw fail();
  return {mode:"test",account:TEST_ACCOUNT,admitted:true,processed:e.processed_at!==null,
    eventType:e.event_type,observedAt:timestamp(e.observed_at),receivedAt:timestamp(e.received_at),
    processedAt:timestamp(e.processed_at,true),nextAttemptAt:e.processed_at===null?timestamp(e.next_attempt_at):null,
    attempts:count(e.attempts),purchase:e.purchase_id===null?null:{id:reference(e.purchase_id),state:e.purchase_state},
    riskRecorded:e.risk_recorded};
}
