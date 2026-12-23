import { createHmac, timingSafeEqual } from "node:crypto";

export const HLS_MEDIA_BASE_PATH = "/api/media/hls";

export interface HlsTokenPayload {
  mediaAssetId: string;
  /** player user id (optional: free preview may be anonymous) */
  userId?: string;
  iat: number;
  exp: number;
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

/** Short-lived HMAC token that authorizes `/api/media/hls/:mediaAssetId/*` access. */
export function signHlsToken(input: {
  mediaAssetId: string;
  userId?: string | null;
  secret: string;
  ttlSeconds?: number;
  nowMs?: number;
}): string {
  const now = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const ttl = input.ttlSeconds ?? 3600;
  const payload: HlsTokenPayload = {
    mediaAssetId: input.mediaAssetId,
    ...(input.userId ? { userId: input.userId } : {}),
    iat: now,
    exp: now + ttl
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmac(body, input.secret)}`;
}

/**
 * Verify an HLS token. When `mediaAssetId` is provided the token must belong to
 * that exact asset, preventing token reuse across media assets.
 */
export function verifyHlsToken(
  token: string,
  secret: string,
  opts: { mediaAssetId?: string; nowMs?: number } = {}
): HlsTokenPayload | null {
  if (typeof token !== "string" || token.length === 0) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, signature] = parts;
  if (!safeEqual(signature, hmac(body, secret))) return null;
  let payload: HlsTokenPayload;
  try {
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as HlsTokenPayload;
    if (typeof decoded?.mediaAssetId !== "string" || typeof decoded?.exp !== "number") return null;
    payload = decoded;
  } catch {
    return null;
  }
  if (opts.mediaAssetId && payload.mediaAssetId !== opts.mediaAssetId) return null;
  if (payload.exp <= Math.floor((opts.nowMs ?? Date.now()) / 1000)) return null;
  return payload;
}

function isAbsoluteUri(uri: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(uri) || uri.startsWith("//");
}

/** Resolve a playlist-relative URI against the directory of `playlistPath`. */
export function resolveHlsPath(playlistPath: string, uri: string): string {
  const dir = playlistPath.includes("/") ? playlistPath.slice(0, playlistPath.lastIndexOf("/")) : "";
  const joined = dir ? `${dir}/${uri}` : uri;
  const segments: string[] = [];
  for (const segment of joined.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  return segments.join("/");
}

/**
 * Rewrite an HLS playlist so every relative URI points back at the signed
 * proxy (`/api/media/hls/:mediaAssetId/<path>?token=...`).
 *
 * Handles:
 * - plain URI lines (variant playlists, `#EXT-X-STREAM-INF` followers, segments)
 * - `URI="..."` attributes inside `#EXT-X-MEDIA` / `#EXT-X-I-FRAME-STREAM-INF` tags
 * - absolute URLs are left untouched
 */
export function rewriteM3u8Playlist(
  content: string,
  opts: { mediaAssetId: string; token: string; playlistPath: string; apiBaseUrl?: string }
): string {
  const base = (opts.apiBaseUrl ?? "").replace(/\/+$/, "");
  const makeSignedUrl = (uri: string): string => {
    const resolved = resolveHlsPath(opts.playlistPath, uri);
    return `${base}${HLS_MEDIA_BASE_PATH}/${opts.mediaAssetId}/${resolved}?token=${encodeURIComponent(opts.token)}`;
  };

  const rewriteUri = (uri: string): string => (isAbsoluteUri(uri) ? uri : makeSignedUrl(uri));

  const lines = content.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      // rewrite URI="..." attributes inside HLS tags
      return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${rewriteUri(uri)}"`);
    }
    return rewriteUri(trimmed);
  });
  return lines.join("\n");
}
