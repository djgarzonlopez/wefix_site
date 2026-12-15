// Explicitly started by a future sandbox deployment only. Importing does not
// schedule anything, open connections or modify the production application.
export function billingWorker({config,service,intervalMs=15000,batchSize=10,onError=()=>{}}){
  if(!["test","live"].includes(config?.mode)||typeof service?.reconcilePendingOne!=="function"||typeof service?.retryOne!=="function"||
    !Number.isSafeInteger(intervalMs)||intervalMs<1000||intervalMs>300000||
    !Number.isSafeInteger(batchSize)||batchSize<1||batchSize>50)throw Error("Invalid sandbox billing worker configuration");
  let running=false,timer=null,active=null;
  async function cycle(){
    for(let i=0;i<batchSize&&running;i++){
      let paid=false,pending=false;
      try{paid=await service.retryOne();}catch{onError("credit_fulfilment");}
      if(!running)break;
      try{pending=await service.reconcilePendingOne();}catch{onError("payment_reconciliation");}
      if(!paid&&!pending)break;
    }
  }
  function tick(){
    if(!running||active)return;
    active=cycle().catch(()=>{try{onError("worker_cycle");}catch{}}).finally(()=>{
      active=null;
      if(running)timer=setTimeout(tick,intervalMs);
    });
  }
  return {
    start(){if(running||active)throw Error("Billing worker already started");running=true;tick();},
    async stop(){running=false;if(timer!==null)clearTimeout(timer);timer=null;if(active)await active;}
  };
}
