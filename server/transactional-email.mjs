// Provider selection is an explicit product decision. Until an adapter is
// approved and implemented, no website transactional email can be delivered.
export function transactionalEmailAvailable(){return false;}
export async function sendSigninLink(){throw new Error("Transactional email delivery not configured");}
