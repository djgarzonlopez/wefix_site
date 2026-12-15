"use strict";
const token=location.hash.slice(1);
history.replaceState(null,"",location.pathname);
const button=document.getElementById("confirm-email"),status=document.getElementById("confirm-status");
if(/^[A-Za-z0-9_-]{43}$/.test(token))button.disabled=false;
else status.textContent="This link is incomplete. Request a new sign-in link.";
button.addEventListener("click",async()=>{
  if(button.disabled)return;
  button.disabled=true;
  try{
    const response=await fetch("/api/email-signin/confirm",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({token})});
    if(!response.ok)throw Error();
    location.replace("/app");
  }catch{status.textContent="This link could not be verified. Request a new sign-in link.";}
});
