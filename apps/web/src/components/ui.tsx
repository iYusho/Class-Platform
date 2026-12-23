"use client";

import { Star } from "lucide-react";

/** 课程封面兜底：无 coverUrl 时展示首字符 + 渐变底 */
export function CoverImage({ title, coverUrl, className = "" }: { title: string; coverUrl?: string | null; className?: string }) {
  if (coverUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={coverUrl} alt={title} className={`object-cover ${className}`} />
    );
  }
  const initial = title.trim().charAt(0).toUpperCase() || "课";
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-blue-500 via-indigo-500 to-violet-600 ${className}`}>
      <span className="text-3xl font-bold text-white/90 select-none">{initial}</span>
    </div>
  );
}

export function ProgressBar({ pct, className = "" }: { pct: number; className?: string }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className={`h-2 w-full overflow-hidden rounded-full bg-slate-200 ${className}`}>
      <div
        className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

export function RatingStars({ value, className = "" }: { value: number; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-0.5 ${className}`} title={`评分 ${value.toFixed(1)}`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`h-3.5 w-3.5 ${i <= Math.round(value) ? "fill-amber-400 text-amber-400" : "fill-slate-200 text-slate-200"}`}
        />
      ))}
    </span>
  );
}

export function Badge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${className || "bg-slate-100 text-slate-600"}`}>
      {children}
    </span>
  );
}

export function Loading({ text = "加载中…" }: { text?: string }) {
  return (
    <div className="flex items-center justify-center py-16 text-sm text-slate-400">
      <span className="mr-2 h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
      {text}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  action
}: {
  tone?: "info" | "warn" | "error";
  title?: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  const tones = {
    info: "border-blue-200 bg-blue-50 text-blue-800",
    warn: "border-amber-200 bg-amber-50 text-amber-800",
    error: "border-rose-200 bg-rose-50 text-rose-800"
  };
  return (
    <div className={`rounded-xl border px-5 py-4 text-sm ${tones[tone]}`} role="alert">
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={title ? "mt-1" : ""}>{children}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function EmptyState({ text }: { text: string }) {
  return <div className="rounded-xl border border-dashed border-slate-200 py-12 text-center text-sm text-slate-400">{text}</div>;
}
