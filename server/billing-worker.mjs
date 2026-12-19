// Explicitly started by the website runtime. Importing has no side effects.
export function billingWorker({config,service,intervalMs=15000,batchSize=10,metrics,onError=()=>{}}){
  if(!["test","live"].includes(config?.mode)||typeof service?.reconcilePendingOne!=="function"||typeof service?.retryOne!=="function"||typeof service?.reconcileRiskOne!=="function"||typeof service?.reconcileWebhookOne!=="function"||
    !Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>300000||
    !Number.isSafeInteger(batchSize)||batchSize<1||batchSize>50)throw Error("Invalid billing worker configuration");
  let running=false,timer=null,active=null,wakePending=false;
  async function cycle(){
    // Report each completed queue iteration, not the whole batch: a busy batch can
    // legitimately take much longer than an individual iteration of requests.
    for(let i=0;i<batchSize&&running;i++){
      let healthy=true,paid=false,pending=false,risk=false,webhook=false;
      try{webhook=await service.reconcileWebhookOne();}catch{healthy=false;onError("webhook_processing");}
      if(!running)break;
      try{paid=await service.retryOne();}catch{healthy=false;onError("credit_fulfilment");}
      if(!running)break;
      try{pending=await service.reconcilePendingOne();}catch{healthy=false;onError("payment_reconciliation");}
      if(!running)break;
      try{risk=await service.reconcileRiskOne();}catch{healthy=false;onError("risk_reconciliation");}
      if(running)metrics?.workerCycle(healthy);
      if(!paid&&!pending&&!risk&&!webhook)break;
    }
  }
  function tick(){
    if(!running||active)return;
    active=cycle().catch(()=>{try{metrics?.workerCycle(false);onError("worker_cycle");}catch{}}).finally(()=>{
      active=null;
      if(running){const delay=wakePending?0:intervalMs;wakePending=false;timer=setTimeout(tick,delay);}
    });
  }
  return {
    start(){if(running||active)throw Error("Billing worker already started");running=true;metrics?.workerStarted();tick();},
    wake(){if(!running)return;if(active){wakePending=true;return;}clearTimeout(timer);timer=null;tick();},
    async stop(){running=false;if(timer!==null)clearTimeout(timer);timer=null;if(active)await active;metrics?.workerStopped();}
  };
}
