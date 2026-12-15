import { betterAuth } from "better-auth";
import { fromNodeHeaders } from "better-auth/node";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { origin, required, isProduction, validateEnvironment } from "./config.mjs";
validateEnvironment();
export const pool = new pg.Pool({connectionString: required("DATABASE_URL"), max: 10});
export const auth = betterAuth({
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
  // Never accept provider identity or account ID from the browser.
  const result = await pool.query('SELECT "accountId" FROM "account" WHERE "userId"=$1 AND "providerId"=$2 LIMIT 2', [user.id,"google"]);
  if (result.rows.length !== 1 || typeof result.rows[0].accountId !== "string" ||
      !/^[A-Za-z0-9_-]{1,255}$/.test(result.rows[0].accountId)) return null;
  return {id:user.id, email:user.email, name:user.name || "WeFix customer", subject:result.rows[0].accountId, sessionId:session.session.id};
}
