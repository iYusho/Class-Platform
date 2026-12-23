export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown;

  constructor(code: string, status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

type QueryParams = Record<string, string | number | boolean | undefined | null>;

/** API 服务基地址（可用 NEXT_PUBLIC_API_BASE_URL 覆盖，默认 http://localhost:4000） */
export function apiBase(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000";
}

/** 便捷常量：当前配置的 API 基地址快照 */
export const API_BASE = apiBase();

function appendQuery(url: URL, params?: QueryParams): void {
  if (!params) return;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }
}

/**
 * 构造指向 API 服务的绝对 URL（默认 http://localhost:4000）。
 * 供 fetch、<a href>、navigator.sendBeacon 等场景统一使用。
 */
export function buildApiUrl(path: string, params?: QueryParams): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const base = apiBase();
  const url = new URL(normalized, base.endsWith("/") ? base : `${base}/`);
  appendQuery(url, params);
  return url.toString();
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

function relative(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

/** 统一 JSON 请求客户端：携带 Cookie 会话，解析统一错误格式。 */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, signal } = options;
  const headers: Record<string, string> = {};
  let payload: BodyInit | undefined;

  if (body !== undefined) {
    if (typeof Blob !== "undefined" && body instanceof Blob) {
      headers["Content-Type"] = body.type || "application/octet-stream";
      payload = body;
    } else {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
  }

  let res: Response;
  try {
    res = await fetch(buildApiUrl(path), {
      method,
      headers,
      body: payload,
      credentials: "include",
      signal
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError("NETWORK_ERROR", 0, "无法连接到课程服务，请稍后重试");
  }

  const text = await res.text();
  let json: unknown;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = undefined;
    }
  }

  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; details?: unknown } } | undefined)?.error;
    throw new ApiError(err?.code ?? `HTTP_${res.status}`, res.status, err?.message ?? `请求失败（${res.status}）`, err?.details);
  }

  return json as T;
}

export const apiGet = <T,>(path: string, params?: QueryParams, signal?: AbortSignal) =>
  apiFetch<T>(relative(path), { method: "GET", signal }) as Promise<T>;

export const apiPost = <T,>(path: string, body?: unknown) => apiFetch<T>(relative(path), { method: "POST", body }) as Promise<T>;

export const apiPut = <T,>(path: string, body?: unknown) => apiFetch<T>(relative(path), { method: "PUT", body }) as Promise<T>;

export const apiPatch = <T,>(path: string, body?: unknown) => apiFetch<T>(relative(path), { method: "PATCH", body }) as Promise<T>;

export const apiDelete = <T,>(path: string) => apiFetch<T>(relative(path), { method: "DELETE" }) as Promise<T>;

/** sendBeacon 兜底上报：POST + text/plain，规避跨域预检。 */
export function beaconPost(path: string, body: unknown): boolean {
  if (typeof navigator === "undefined" || typeof navigator.sendBeacon !== "function") return false;
  const blob = new Blob([JSON.stringify(body)], { type: "text/plain" });
  return navigator.sendBeacon(buildApiUrl(path), blob);
}
