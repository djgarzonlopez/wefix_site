"use strict";
document.addEventListener("click",async event=>{
  const button=event.target.closest("[data-google-signin],[data-signout]");
  if(!button)return;
  button.disabled=true;
  const signout=button.hasAttribute("data-signout");
  const upload=button.hasAttribute("data-app-signin");
  const billing=button.hasAttribute("data-billing-signin"),newTicket=button.hasAttribute("data-new-ticket-signin");
  const raw=button.getAttribute("data-support-reference"),reference=typeof raw==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(raw)?raw:"";
  const callbackURL=upload?"/app":billing?"/billing/checkout":newTicket?"/help/conversations/new"+(reference?"?reference="+reference:""):"/help/conversations";
  const errorCallbackURL="/sign-in?next="+(upload?"app":billing?"billing":newTicket?"new-ticket":"tickets")+"&error=1"+(newTicket&&reference?"&reference="+reference:"");
  try{
    const response=await fetch(signout?"/api/auth/sign-out":"/api/auth/sign-in/social",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(signout?{}:{provider:"google",callbackURL,errorCallbackURL})});
    if(!response.ok)throw new Error();
    if(signout){location.assign("/help");return;}
    const data=await response.json(),target=new URL(data.url);
    if(target.origin!=="https://accounts.google.com")throw new Error();
    location.assign(target.href);
  }catch{const status=document.getElementById("auth-status");if(status)status.textContent="Sign-in is unavailable. Please try again.";else alert("Unable to sign out. Please try again.");button.disabled=false;}
});
