function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/**
 * 将秒数格式化为播放器时间戳：`mm:ss`，超过 1 小时为 `h:mm:ss`。
 * 非法输入（NaN / 负数）返回 `00:00`。
 */
export function formatDuration(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return "00:00";
  const sec = Math.floor(totalSec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

/** 中文可读时长：用于课程卡片、章节列表等（如 `3 小时 12 分钟` / `8 分钟` / `45 秒`）。 */
export function formatDurationCN(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec <= 0) return "0 分钟";
  const sec = Math.floor(totalSec);
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} 小时`);
  if (m > 0) parts.push(`${m} 分钟`);
  if (parts.length === 0 || (parts.length === 1 && h === 0 && s > 0)) parts.push(`${s} 秒`);
  return parts.join(" ");
}

/** 日期时间展示（中文）：`2026-03-14 09:30`。无效输入返回空串。 */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 相对时间：`3 分钟前` / `2 天前`，超过 7 天回退到绝对日期。 */
export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} 天前`;
  return formatDateTime(iso);
}
