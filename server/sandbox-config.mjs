import {paymentConfig} from "./stripe.mjs";
const token=v=>typeof v==="string"&&/^[A-Za-z0-9_-]{32,128}$/.test(v);
export function sandboxConfig(env=process.env){
  const origin=env.WEFIX_SANDBOX_ORIGIN;
  if(origin!=="http://localhost:3080"||env.WEFIX_SANDBOX_ADMISSION!=="local-disposable-test-only")throw Error("Sandbox admission required");
  if(Object.keys(env).some(k=>/^(MAI_WEFIX_|BETTER_AUTH_|GOOGLE_|CHATWOOT_)/.test(k)&&env[k]))throw Error("Production integration configuration is forbidden");
  if(env.DATABASE_URL)throw Error("Shared database configuration forbidden");
  const password=env.WEFIX_SANDBOX_DB_PASSWORD,access=env.WEFIX_SANDBOX_ACCESS_TOKEN,metrics=env.MAI_METRICS_TOKEN;
  if(![password,access,metrics].every(token)||new Set([password,access,metrics]).size!==3)throw Error("Independent sandbox credentials required");
  const stripe=paymentConfig(env);
  if(stripe.mode!=="test"||stripe.packages.some(p=>!["eur","gbp","usd","cad","aud"].includes(p.currency)))throw Error("Only approved sandbox currency and test mode allowed");
  return {origin,password,access,metrics,stripe};
}
