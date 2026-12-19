const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function mountCreditHistory(doc,win,fetchImpl=fetch){
  const $=id=>doc.getElementById(id);
  const table=$("credit-history-table"),rows=$("credit-history-rows"),status=$("credit-history-status"),note=$("credit-history-note"),more=$("credit-history-more");
  if(!table||!rows||!status||!note||!more)return;
  let cursor=null,loading=false,refreshQueued=false,retryReset=false;
  async function load(reset){
    if(loading){if(reset)refreshQueued=true;return;}
    loading=true;more.disabled=true;retryReset=reset;
    if(reset)status.textContent="Loading credit history…";
    try{
      const response=await fetchImpl("/api/billing/credit-history"+(!reset&&cursor?"?cursor="+encodeURIComponent(cursor):""),{credentials:"same-origin",cache:"no-store"});
      if(!response.ok)throw Error();
      const data=await response.json();
      if(!["test","live"].includes(data?.mode)||typeof data.available!=="boolean"||!Array.isArray(data.items)||data.items.length>50||
        (data.nextCursor!==null&&(typeof data.nextCursor!=="string"||!UUID.test(data.nextCursor))))throw Error();
      if(!data.available){
        if(data.items.length||data.nextCursor)throw Error();
        rows.textContent="";table.hidden=true;more.hidden=true;cursor=null;note.textContent="";
        status.textContent="Credit history is not connected yet.";return;
      }
      if(data.mode!=="test")throw Error();
      const elements=data.items.map(item=>{
        if(!UUID.test(item?.id)||item.kind!=="purchase"||!Number.isSafeInteger(item.credits)||item.credits<1||typeof item.date!=="string"||!Number.isFinite(Date.parse(item.date)))throw Error();
        const tr=doc.createElement("tr");
        for(const label of [new Intl.DateTimeFormat(undefined,{dateStyle:"medium"}).format(new Date(item.date)),"Credits purchased","+"+new Intl.NumberFormat().format(item.credits)]){
          const td=doc.createElement("td");td.textContent=label;tr.append(td);
        }
        return tr;
      });
      if(data.nextCursor!==null&&data.nextCursor!==data.items.at(-1)?.id)throw Error();
      if(reset)rows.textContent="";
      for(const row of elements)rows.append(row);
      cursor=data.nextCursor;
      table.hidden=reset&&!elements.length;
      more.hidden=cursor===null;more.textContent="Show more";retryReset=false;
      note.textContent="Test credits only. Photo-job credit changes are not connected in this environment.";
      status.textContent=table.hidden?"No credit changes yet.":"";
    }catch{status.textContent="Unable to load credit history. Try again.";more.textContent="Try again";more.hidden=false;}
    finally{loading=false;more.disabled=false;if(refreshQueued){refreshQueued=false;void load(true);}}
  }
  more.addEventListener("click",()=>load(retryReset||cursor===null));
  win.addEventListener("wefix:credits-changed",()=>load(true));
  win.addEventListener("pageshow",e=>{if(e.persisted)load(true);});
  doc.addEventListener("visibilitychange",()=>{if(doc.visibilityState==="visible")load(true);});
  void load(true);
}
