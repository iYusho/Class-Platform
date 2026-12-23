import { createHmac, timingSafeEqual } from "node:crypto";
import { ErrorCode } from "@class-platform/shared";
import { AppError } from "./errors.js";

export const SESSION_COOKIE_NAME = "cp_session";
export const OIDC_STATE_COOKIE = "cp_oidc_state";
export const OIDC_VERIFIER_COOKIE = "cp_oidc_verifier";
export const OIDC_REDIRECT_COOKIE = "cp_oidc_redirect";

export interface SessionPayload {
  userId: string;
  role: string;
  /** issued at (epoch seconds) */
  iat: number;
  /** expires at (epoch seconds) */
  exp: number;
}

function toBase64Url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

function hmac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** Sign a session: `base64url(payload).hmac-sha256` (stateless HttpOnly cookie value). */
export function signSessionToken(
  payload: Omit<SessionPayload, "iat" | "exp"> & { iat?: number; exp?: number },
  secret: string,
  ttlSeconds = 604800,
  nowMs: number = Date.now()
): string {
  const now = Math.floor(nowMs / 1000);
  const full: SessionPayload = {
    userId: payload.userId,
    role: payload.role,
    iat: payload.iat ?? now,
    exp: payload.exp ?? (payload.iat ?? now) + ttlSeconds
  };
  if (full.exp <= full.iat) {
    throw new Error("Session expiry must be after issued-at");
  }
  const body = toBase64Url(JSON.stringify(full));
  return `${body}.${hmac(body, secret)}`;
}

/**
 * Verify a signed session token. Returns the payload when the signature is
 * valid and the token is not expired, otherwise `null`.
 */
export function verifySessionToken(token: string, secret: string, nowMs: number = Date.now()): SessionPayload | null {
  if (typeof token !== "string" || token.length === 0) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = parts;
  if (!safeEqual(signature, hmac(body, secret))) return null;
  let payload: SessionPayload;
  try {
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SessionPayload;
    if (typeof decoded?.userId !== "string" || typeof decoded?.exp !== "number") return null;
    payload = decoded;
  } catch {
    return null;
  }
  if (payload.exp <= Math.floor(nowMs / 1000)) return null;
  return payload;
}

/** Extract the session token from the `cp_session` cookie or `Authorization: Bearer` header. */
export function extractSessionToken(headers: { authorization?: string | string[] }, cookies: Record<string, string | undefined>): string | null {
  const bearer = headers.authorization;
  const rawBearer = Array.isArray(bearer) ? bearer[0] : bearer;
  if (rawBearer && rawBearer.toLowerCase().startsWith("bearer ")) {
    const token = rawBearer.slice(7).trim();
    if (token) return token;
  }
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  return typeof cookieToken === "string" && cookieToken.length > 0 ? cookieToken : null;
}

export interface SessionUserLike {
  id: string;
  role: string;
}

/** Throw a unified 401 when the user is missing. */
export function ensureAuthenticated<T extends SessionUserLike | null | undefined>(user: T): T & SessionUserLike {
  if (!user) {
    throw AppError.unauthorized("请先登录后再访问该资源");
  }
  return user as T & SessionUserLike;
}

/** Throw a unified 403 unless the user owns one of the given roles. */
export function ensureRole(user: SessionUserLike | null | undefined, roles: readonly string[]): void {
  const current = ensureAuthenticated(user);
  if (!roles.includes(current.role)) {
    throw AppError.forbidden("当前账号没有执行该操作的权限", {
      requiredRoles: roles,
      currentRole: current.role
    });
  }
}
