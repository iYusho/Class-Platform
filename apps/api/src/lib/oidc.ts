import { createHash, createPublicKey, randomBytes, verify as cryptoVerify } from "node:crypto";
import { AppError } from "./errors.js";
import type { ApiEnv } from "../env.js";

/**
 * Standard OIDC (Authorization Code + PKCE S256) / JWKS implementation built on
 * `fetch` + `node:crypto`, per docs/architecture.md §3. `openid-client` could
 * be swapped in later; this keeps the API dependency-light and testable.
 */

export interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

interface JsonWebKey {
  kid?: string;
  kty?: string;
  use?: string;
  alg?: string;
  n?: string;
  e?: string;
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(10000) });
  } catch (error) {
    throw AppError.iamUnavailable(`无法连接 OIDC Provider: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw AppError.iamUnavailable(`OIDC Provider 返回 ${response.status}`);
  }
  try {
    return (await response.json()) as T;
  } catch {
    throw AppError.iamUnavailable("OIDC Provider 返回了无法解析的响应");
  }
}

export async function discoverOidc(issuerUrl: string): Promise<OidcDiscovery> {
  const discovery = await fetchJson<OidcDiscovery>(
    `${issuerUrl.replace(/\/+$/, "")}/.well-known/openid-configuration`
  );
  if (!discovery.authorization_endpoint || !discovery.token_endpoint || !discovery.jwks_uri) {
    throw AppError.iamUnavailable("OIDC discovery 文档缺少必要端点");
  }
  return discovery;
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(48).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

export function buildAuthorizeUrl(
  discovery: OidcDiscovery,
  opts: { clientId: string; redirectUri: string; scopes: string; state: string; codeChallenge: string }
): string {
  const params = new URLSearchParams({
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    response_type: "code",
    scope: opts.scopes,
    state: opts.state,
    code_challenge: opts.codeChallenge,
    code_challenge_method: "S256"
  });
  return `${discovery.authorization_endpoint}?${params.toString()}`;
}

export interface TokenExchangeResult {
  idToken: string;
  accessToken?: string;
}

export async function exchangeAuthorizationCode(
  discovery: OidcDiscovery,
  opts: { clientId: string; clientSecret: string; redirectUri: string; code: string; verifier: string }
): Promise<TokenExchangeResult> {
  let response: Response;
  try {
    response = await fetch(discovery.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: opts.clientId,
        client_secret: opts.clientSecret,
        redirect_uri: opts.redirectUri,
        code: opts.code,
        code_verifier: opts.verifier
      }),
      signal: AbortSignal.timeout(10000)
    });
  } catch (error) {
    throw AppError.iamUnavailable(`OIDC token endpoint 请求失败: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    throw AppError.iamUnavailable(`OIDC token endpoint 返回 ${response.status}`);
  }
  const body = (await response.json()) as { id_token?: string; access_token?: string };
  if (!body.id_token) {
    throw AppError.iamUnavailable("OIDC token 响应缺少 id_token");
  }
  return { idToken: body.id_token, accessToken: body.access_token };
}

function base64UrlDecodeJson<T>(segment: string): T {
  return JSON.parse(Buffer.from(segment, "base64url").toString("utf8")) as T;
}

async function fetchJwks(jwksUri: string): Promise<JsonWebKey[]> {
  const body = await fetchJson<{ keys?: JsonWebKey[] }>(jwksUri);
  return body.keys ?? [];
}

/** Verify an RS256 id_token against the issuer's JWKS and validate iss/aud/exp. */
export async function verifyIdToken(
  idToken: string,
  opts: { issuer: string; audience: string; jwksUri: string; nowMs?: number }
): Promise<Record<string, unknown>> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw AppError.unauthorized("id_token 格式不正确");
  }
  let header: { alg?: string; kid?: string };
  let claims: Record<string, unknown>;
  try {
    header = base64UrlDecodeJson(parts[0]);
    claims = base64UrlDecodeJson(parts[1]);
  } catch {
    throw AppError.unauthorized("id_token 无法解码");
  }
  if (header.alg !== "RS256") {
    throw AppError.unauthorized(`不支持的 id_token 算法: ${header.alg ?? "unknown"}`);
  }

  const jwks = await fetchJwks(opts.jwksUri);
  const candidates = jwks.filter(
    (key) => key.kty === "RSA" && (!header.kid || !key.kid || key.kid === header.kid)
  );
  if (candidates.length === 0) {
    throw AppError.iamUnavailable("JWKS 中找不到匹配的签名密钥");
  }

  const signedData = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], "base64url");
  let signatureValid = false;
  for (const jwk of candidates) {
    try {
      const keyObject = createPublicKey({ key: jwk as unknown as import("node:crypto").JsonWebKey, format: "jwk" });
      if (cryptoVerify("RSA-SHA256", signedData, keyObject, signature)) {
        signatureValid = true;
        break;
      }
    } catch {
      // try next key
    }
  }
  if (!signatureValid) {
    throw AppError.unauthorized("id_token 签名校验失败");
  }

  const now = Math.floor((opts.nowMs ?? Date.now()) / 1000);
  if (claims.iss !== opts.issuer) {
    throw AppError.unauthorized("id_token issuer 不匹配");
  }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(opts.audience)) {
    throw AppError.unauthorized("id_token audience 不匹配");
  }
  if (typeof claims.exp !== "number" || claims.exp <= now) {
    throw AppError.unauthorized("id_token 已过期");
  }
  return claims;
}

export interface OidcProfileClaims {
  subject: string;
  personId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  oucId: string | null;
  oucUserType: string | null;
  personTypes: string[];
}

/**
 * Map verified id_token claims to our profile shape.
 * `email` / `ouc_id` / `ouc_real_profile_picture` are all optional upstream;
 * `person_id` is mandatory (it is the identity primary key).
 */
export function mapIdTokenClaims(claims: Record<string, unknown>): OidcProfileClaims {
  const subject = typeof claims.sub === "string" ? claims.sub : "";
  const personId =
    (typeof claims.person_id === "string" && claims.person_id) ||
    (typeof claims.personId === "string" && claims.personId) ||
    "";
  if (!subject || !personId) {
    throw AppError.unauthorized("id_token 缺少 sub / person_id claim", { hasSub: !!subject, hasPersonId: !!personId });
  }
  const personTypes = Array.isArray(claims.person_types)
    ? (claims.person_types as unknown[]).filter((t): t is string => typeof t === "string")
    : [];
  return {
    subject,
    personId,
    name:
      (typeof claims.name === "string" && claims.name) ||
      (typeof claims.preferred_username === "string" && claims.preferred_username) ||
      "未知用户",
    email: typeof claims.email === "string" ? claims.email : null,
    avatarUrl:
      (typeof claims.ouc_real_profile_picture === "string" && claims.ouc_real_profile_picture) ||
      (typeof claims.picture === "string" && claims.picture) ||
      null,
    oucId: typeof claims.ouc_id === "string" ? claims.ouc_id : null,
    oucUserType: typeof claims.ouc_user_type === "string" ? claims.ouc_user_type : null,
    personTypes
  };
}

/** Build a Keycloak-style end-session URL (used by POST /api/auth/logout). */
export function buildEndSessionUrl(env: ApiEnv): string | undefined {
  if (env.authMode !== "oidc" || !env.oidc.issuerUrl) return undefined;
  const params = new URLSearchParams({
    post_logout_redirect_uri: env.oidc.postLogoutRedirectUri,
    client_id: env.oidc.clientId
  });
  return `${env.oidc.issuerUrl}/protocol/openid-connect/logout?${params.toString()}`;
}
