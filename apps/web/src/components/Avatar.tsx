"use client";

interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const SIZES = {
  sm: "w-8 h-8 text-xs",
  md: "w-9 h-9 text-sm",
  lg: "w-12 h-12 text-lg"
};

const FALLBACK_COLORS = [
  "bg-blue-600",
  "bg-emerald-600",
  "bg-violet-600",
  "bg-orange-500",
  "bg-cyan-600",
  "bg-rose-500"
];

function colorForName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return FALLBACK_COLORS[hash % FALLBACK_COLORS.length];
}

/**
 * 头像组件：研究生/教工等缺失 avatarUrl（无 ouc_real_profile_picture）时
 * 兜底为「名字首字符 + 稳定配色」的文字头像。
 */
export default function Avatar({ name, avatarUrl, size = "md", className = "" }: AvatarProps) {
  const initial = (name || "?").trim().charAt(0).toUpperCase() || "?";
  if (avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={avatarUrl}
        alt={name}
        className={`${SIZES[size]} rounded-full object-cover ring-1 ring-slate-200 ${className}`}
      />
    );
  }
  return (
    <span
      aria-label={`${name} 的头像`}
      className={`${SIZES[size]} ${colorForName(name)} inline-flex items-center justify-center rounded-full font-semibold text-white select-none shrink-0 ${className}`}
    >
      {initial}
    </span>
  );
}
