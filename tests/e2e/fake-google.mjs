// A local stand-in for Google's OpenID Connect endpoints, for automated tests only.
// It checks what Google checks (client, code, PKCE, redirect URI) and signs real RS256
// ID tokens, so the app's validation runs for real. A `mode` produces a bad token.
import { createHash, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const b64 = (v) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export function startFakeGoogle(port, { clientId = "e2e-client-id", clientSecret = "e2e-client-value" } = {}) {
  const issuer = `http://localhost:${port}`;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const attacker = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  const kid = "fake-key";
  const codes = new Map();
  const state = { next: { sub: "default-sub", email: "default@gmail.test", email_verified: true, name: "Default Person" }, lastAuthorize: null };

  const sign = (claims, key = privateKey) => {
    const body = `${b64({ alg: "RS256", kid, typ: "JWT" })}.${b64(claims)}`;
    return `${body}.${createSign("RSA-SHA256").update(body).sign(key).toString("base64url")}`;
  };

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, issuer);
    const send = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    let body = "";
    for await (const chunk of req) body += chunk;

    if (url.pathname === "/.well-known/openid-configuration") {
      return send(200, {
        issuer,
        authorization_endpoint: `${issuer}/o/authorize`,
        token_endpoint: `${issuer}/token`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (url.pathname === "/jwks") return send(200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" }] });
    if (url.pathname === "/__next") {
      state.next = JSON.parse(body);
      return send(200, { ok: true });
    }
    if (url.pathname === "/__last") return send(200, state.lastAuthorize);
    if (url.pathname === "/o/authorize") {
      state.lastAuthorize = Object.fromEntries(url.searchParams);
      const back = new URL(url.searchParams.get("redirect_uri"));
      back.searchParams.set("state", url.searchParams.get("state") ?? "");
      if (state.next.error) back.searchParams.set("error", state.next.error);
      else {
        const code = randomUUID();
        codes.set(code, { ...Object.fromEntries(url.searchParams), identity: state.next });
        back.searchParams.set("code", code);
      }
      res.writeHead(302, { location: back.href });
      return res.end();
    }
    if (url.pathname === "/token") {
      const p = new URLSearchParams(body);
      const grant = codes.get(p.get("code"));
      codes.delete(p.get("code"));
      const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
      if (p.get("client_id") !== clientId || p.get("client_secret") !== clientSecret) return send(401, { error: "invalid_client" });
      if (!grant || grant.redirect_uri !== p.get("redirect_uri") || grant.code_challenge !== challenge) return send(400, { error: "invalid_grant" });
      const { mode, ...identity } = grant.identity;
      const t = Math.floor(Date.now() / 1000);
      const claims = { iss: issuer, aud: clientId, iat: t, exp: t + 3600, nonce: grant.nonce, ...identity };
      if (mode === "wrong_iss") claims.iss = "https://accounts.evil.test";
      if (mode === "wrong_aud") claims.aud = "someone-elses-client";
      if (mode === "expired") Object.assign(claims, { iat: t - 7200, exp: t - 3600 });
      if (mode === "wrong_nonce") claims.nonce = "not-the-nonce";
      let id_token = sign(claims, mode === "bad_signature" ? attacker : privateKey);
      if (mode === "tampered") {
        const [h, , s] = id_token.split(".");
        id_token = `${h}.${b64({ ...claims, sub: "someone-else" })}.${s}`;
      }
      return send(200, { access_token: "fake-access", token_type: "Bearer", expires_in: 3600, scope: "openid email profile", id_token });
    }
    send(404, { error: "not_found" });
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ issuer, close: () => new Promise((r) => server.close(r)) })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startFakeGoogle(Number(process.argv[2]) || 3219);
