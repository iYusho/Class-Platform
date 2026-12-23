export const PLAYBACK_RATES = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0] as const;

/** 清晰度标签（高 → 低），`auto` 表示 ABR 自适应。 */
export const QUALITY_LABELS = ["1080p", "720p", "480p", "360p"] as const;
export type QualityLabel = (typeof QUALITY_LABELS)[number] | "auto";

export const PREFERRED_QUALITY_STORAGE_KEY = "cp:preferred-quality";
export const PREFERRED_RATE_STORAGE_KEY = "cp:playback-rate";

/** 按媒体高度映射到清晰度标签（例如 1084 -> 1080p）。 */
export function qualityLabelForHeight(height: number): QualityLabel {
  if (height >= 1070) return "1080p";
  if (height >= 700) return "720p";
  if (height >= 440) return "480p";
  return "360p";
}

const qualityRank = (label: string): number => {
  const idx = QUALITY_LABELS.indexOf(label as QualityLabel as (typeof QUALITY_LABELS)[number]);
  // 未知标签（如 auto）排在末尾
  return idx === -1 ? QUALITY_LABELS.length : idx;
};

/**
 * 清晰度标签排序：高分辨率在前，未知标签排在末尾。
 * 返回新数组，不修改入参。
 */
export function sortQualityLabels(labels: readonly string[]): string[] {
  return [...labels].sort((a, b) => qualityRank(a) - qualityRank(b));
}

/**
 * 从 hls.js 的 levels 中挑选匹配偏好清晰度的 level 下标。
 * 找不到时返回 -1（保持 ABR 自动）。
 */
export function pickPreferredLevelIndex(
  levels: readonly { height?: number }[],
  preferred: string | null | undefined
): number {
  if (!preferred || preferred === "auto") return -1;
  const idx = levels.findIndex((l) => l.height !== undefined && qualityLabelForHeight(l.height) === preferred);
  return idx;
}

/** 校验并收敛倍速，防止 localStorage 中出现非法值。 */
export function sanitizePlaybackRate(rate: unknown): number | null {
  const n = typeof rate === "string" ? Number(rate) : rate;
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  return (PLAYBACK_RATES as readonly number[]).includes(n) ? n : null;
}

/**
 * 计算应恢复到的播放位置：
 * - 无有效进度或 <= 5s 时从 0 开始；
 * - 接近结尾（距结尾 <= 10s）时从 0 重播；
 * - 否则恢复 lastPositionSec。
 */
export function computeResumePosition(lastPositionSec: number | undefined | null, durationSec: number | undefined | null): number {
  if (!Number.isFinite(lastPositionSec) || (lastPositionSec ?? 0) <= 5) return 0;
  const pos = lastPositionSec as number;
  if (Number.isFinite(durationSec) && durationSec && durationSec > 0 && durationSec - pos <= 10) return 0;
  return Math.floor(pos);
}
