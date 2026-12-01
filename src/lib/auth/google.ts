import "server-only";
import * as oidc from "openid-client";
import { z } from "zod";
import { env, isGoogleConfigured } from "../env";
import { safeNext } from "../schemas-auth";

/**
 * Google OpenID Connect, through openid-client. It checks the ID token's
 * signature, issuer, audience and expiry, plus the state, nonce and PKCE values
 * kept in a short-lived cookie in this browser. Google only proves who someone
 * is: accounts, companies and sessions stay with lib/services/google-accounts.ts.
 */
const GOOGLE_ISSUER = "https://accounts.google.com";
/** Basic sign-in information only. */
const SCOPES = "openid email profile";

export type GoogleAudience = "signin" | "signup" | "admin";

export interface GoogleFlow {
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  from: GoogleAudience;
}

export interface GoogleClaims {
  subject: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

/** The automated tests' local stand-in for Google. Never honored on a deployment. */
const testIssuer = () => (process.env.E2E === "1" && !process.env.VERCEL ? process.env.GOOGLE_OIDC_ISSUER?.trim() || "" : "");

let cached: { key: string; config: Promise<oidc.Configuration> } | null = null;

function googleConfig() {
  const issuer = testIssuer() || GOOGLE_ISSUER;
  const key = `${issuer}|${env.googleClientId}|${env.googleClientSecret}`;
  if (cached?.key === key) return cached.config;
  const config = oidc.discovery(new URL(issuer), env.googleClientId, env.googleClientSecret, undefined, {
    timeout: 10,
    // Without enableNonRepudiationChecks the library takes an ID token's signature on trust, because the token came directly from Google over TLS.
    execute: [oidc.enableNonRepudiationChecks, ...(issuer.startsWith("http:") ? [oidc.allowInsecureRequests] : [])],
  });
  cached = { key, config };
  config.catch(() => {
    if (cached?.config === config) cached = null; // try discovery again next time
  });
  return config;
}

const redirectUri = (origin: string) => `${origin}/api/auth/google/callback`;

/** Where to send the browser, and the values to keep in this browser until it comes back. */
export async function beginGoogleSignIn(origin: string, next: string, from: GoogleAudience): Promise<{ url: string; flow: GoogleFlow }> {
  const flow: GoogleFlow = { state: oidc.randomState(), nonce: oidc.randomNonce(), verifier: oidc.randomPKCECodeVerifier(), next, from };
  const url = oidc.buildAuthorizationUrl(await googleConfig(), {
    redirect_uri: redirectUri(origin),
    scope: SCOPES,
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(flow.verifier),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { url: url.href, flow };
}

/** Exchange the code and validate the ID token. Throws if anything doesn't check out. */
export async function verifyGoogleCallback(callbackUrl: URL, flow: GoogleFlow): Promise<GoogleClaims> {
  const tokens = await oidc.authorizationCodeGrant(
    await googleConfig(),
    callbackUrl,
    { pkceCodeVerifier: flow.verifier, expectedState: flow.state, expectedNonce: flow.nonce, idTokenExpected: true },
    { redirect_uri: redirectUri(callbackUrl.origin) },
  );
  const claims = tokens.claims();
  if (!claims?.sub) throw new Error("Google's response had no subject.");
  return {
    subject: claims.sub,
    email: typeof claims.email === "string" ? claims.email.trim().toLowerCase() : null,
    emailVerified: claims.email_verified === true,
    name: typeof claims.name === "string" ? claims.name.trim().slice(0, 120) : null,
  };
}

const FlowSchema = z.object({ state: z.string().min(1), nonce: z.string().min(1), verifier: z.string().min(1), next: z.string(), from: z.enum(["signin", "signup", "admin"]) });

export const encodeFlow = (flow: GoogleFlow) => Buffer.from(JSON.stringify(flow)).toString("base64url");

export function decodeFlow(value: string | undefined): GoogleFlow | null {
  if (!value) return null;
  try {
    const flow = FlowSchema.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
    return { ...flow, next: safeNext(flow.next, defaultNext(flow.from)) };
  } catch {
    return null;
  }
}

export const defaultNext = (from: GoogleAudience) => (from === "admin" ? "/admin" : from === "signup" ? "/projects/new" : "/dashboard");

export { isGoogleConfigured };
