// A reference is an untrusted diagnostic hint, never proof of ownership.
export const validSupportReference=value=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
export const ticketPath=reference=>"/help/conversations/new"+(validSupportReference(reference)?"?reference="+reference:"");
export const ticketSignInPath=reference=>"/sign-in?next=new-ticket"+(validSupportReference(reference)?"&reference="+reference:"");
export function ticketMessage(message,reference){
  return validSupportReference(reference)?message+"\n\nCustomer-provided support reference: "+reference:message;
}
