import { betterAuth } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";
import pg from "pg";
import { randomUUID,randomBytes } from "node:crypto";
import {deletionPending} from "./account-deletion.mjs";
import {magicLink} from "better-auth/plugins";
import {engineConfigured} from "./engine.mjs";
import {transactionalEmailAvailable,sendSigninLink} from "./transactional-email.mjs";
import { origin, required, isProduction, validateEnvironment } from "./config.mjs";
validateEnvironment();
export const pool = new pg.Pool({connectionString: required("DATABASE_URL"), max: 10,connectionTimeoutMillis:3000,statement_timeout:5000,query_timeout:6000});
export const nativeEmailEnabled=transactionalEmailAvailable()&&engineConfigured();
export const auth = betterAuth({
  plugins:nativeEmailEnabled?[magicLink({expiresIn:900,storeToken:"hashed",generateToken:()=>randomBytes(32).toString("base64url"),sendMagicLink:async({email,token})=>{await sendSigninLink(email,token);}})]:[],
  appName: "WeFix",
  baseURL: origin,
  basePath: "/api/auth",
  trustedOrigins: [origin],
  secret: required("BETTER_AUTH_SECRET"),
  database: pool,
  emailAndPassword: {enabled: false},
  socialProviders: {google: {
    clientId: required("GOOGLE_CLIENT_ID"),
    clientSecret: required("GOOGLE_CLIENT_SECRET"),
    prompt: "select_account",
    disableIdTokenSignIn: true,
  }},
  account: {encryptOAuthTokens: true, accountLinking: {enabled: false}},
  session: {expiresIn: 60*60*24*7, updateAge: 60*60*24, cookieCache: {enabled: false}},
  rateLimit: {enabled: true, storage: "database", window: 60, max: 60,
    customRules: {"/sign-in/social": {window:60,max:10}}},
  advanced: {cookiePrefix: "wefix", useSecureCookies: isProduction,
    defaultCookieAttributes: {httpOnly: true, secure: isProduction, sameSite: "lax", path: "/"},
    database: {generateId: () => randomUUID()}},
  telemetry: {enabled: false},
  logger: {disabled: true},
  onAPIError: {errorURL: "/sign-in?next=tickets&error=1"},
});
export async function identity(req) {
  const session = await auth.api.getSession({headers: fromNodeHeaders(req.headers), query: {disableCookieCache:true}});
  const user = session?.user;
  if (!user || user.emailVerified !== true || !user.id || !user.email) return null;
  if(await deletionPending(pool,user.id))return null;
  // Never accept provider identity or account ID from the browser.
  const result = await pool.query('SELECT "accountId" FROM "account" WHERE "userId"=$1 AND "providerId"=$2 LIMIT 2', [user.id,"google"]);
  if(result.rows.length>1)return null;
  const subject=result.rows.length===1?result.rows[0].accountId:nativeEmailEnabled&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(user.id)?"email:"+user.id:null;
  if(typeof subject!=="string"||(!/^[A-Za-z0-9_-]{1,255}$/.test(subject)&&!/^email:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(subject)))return null;
  return {id:user.id,email:user.email,name:user.name||"WeFix customer",subject,sessionId:session.session.id};
}
