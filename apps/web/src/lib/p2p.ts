export const PREFERRED_P2P_STORAGE_KEY = "cp.player.p2p";

export interface P2PStats {
  peersCount: number;
  p2pBytes: number;
  httpBytes: number;
  uploadedBytes: number;
}

export function createInitialP2PStats(): P2PStats {
  return {
    peersCount: 0,
    p2pBytes: 0,
    httpBytes: 0,
    uploadedBytes: 0
  };
}

/**
 * 为同一媒体资源生成跨用户、跨域名一致的 P2P Swarm ID：
 * - 不同学员拿到的签名 URL 携带不同的 `?token=...`，必须剥离签名参数；
 * - 命中 `/api/media/hls/:mediaAssetId/...` 时直接以资产 ID 命名群组，
 *   确保同一课程的观众无论通过内网域名还是公网入口都能进入同一个 P2P Swarm。
 */
export function deriveP2PSwarmId(masterUrl: string): string {
  try {
    const parsed = new URL(masterUrl, "http://localhost");
    const match = parsed.pathname.match(/\/api\/media\/hls\/([^/]+)\//);
    if (match?.[1]) {
      return `class-platform:hls:${match[1]}`;
    }
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return masterUrl.split("?")[0] || "class-platform:hls:unknown";
  }
}

/**
 * 解析自定义的 WebTorrent 信令 Tracker 列表；为空时返回 undefined，交由 p2p-media-loader 使用默认 Tracker。
 */
export function parseTrackerList(raw?: string | null): string[] | undefined {
  if (!raw) return undefined;
  const list = raw
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter((item) => item.startsWith("wss://") || item.startsWith("ws://"));
  return list.length > 0 ? list : undefined;
}

export function isP2PEnvEnabled(): boolean {
  return process.env.NEXT_PUBLIC_P2P_ENABLED !== "false";
}

export function computeP2PRatioPct(stats: Pick<P2PStats, "p2pBytes" | "httpBytes">): number {
  const total = stats.p2pBytes + stats.httpBytes;
  if (total <= 0) return 0;
  return Math.round((stats.p2pBytes / total) * 100);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(value)} B` : `${value.toFixed(1)} ${units[idx]}`;
}
