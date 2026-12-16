// Bounded, read-only browser polling. Only a deliberate user action may
// invoke provider reconciliation or create/confirm/cancel a checkout.
export const STATUS_DELAYS=Object.freeze([2000,3000,5000,8000,10000,15000,15000,15000,15000]);
export function statusPoller({read,onStatus,onError=()=>true,onExhausted=()=>{},schedule=setTimeout,cancel=clearTimeout,delays=STATUS_DELAYS}){
  let run=null,paused=false;
  function stop(){
    const old=run;run=null;
    if(old){if(old.timer!==null)cancel(old.timer);old.controller?.abort();}
  }
  function queue(r){
    if(run!==r||paused||r.timer!==null||r.controller)return;
    if(r.index===delays.length){run=null;onExhausted(r.id);return;}
    r.timer=schedule(()=>{r.timer=null;void tick(r);},delays[r.index]);
  }
  async function tick(r){
    if(run!==r||paused)return;
    const controller=new AbortController();r.controller=controller;r.index++;
    let keep=true;
    try{
      const status=await read(r.id,controller.signal);
      if(run!==r||controller.signal.aborted)return;
      keep=onStatus(status,r.id)!==false;
    }catch(error){
      if(run!==r||controller.signal.aborted)return;
      keep=onError(error,r.id)!==false;
    }finally{
      if(r.controller===controller)r.controller=null;
      if(run===r){if(keep)queue(r);else stop();}
    }
  }
  return {
    start(id){
      if(run?.id===id)return;
      stop();run={id,index:0,timer:null,controller:null};queue(run);
    },
    stop,
    pause(){
      paused=true;
      if(run?.timer!==null&&run?.timer!==undefined){cancel(run.timer);run.timer=null;}
      run?.controller?.abort();
    },
    resume(){paused=false;if(run)queue(run);}
  };
}
