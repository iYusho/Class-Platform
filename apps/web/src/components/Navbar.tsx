"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { GraduationCap, LogOut, LogIn } from "lucide-react";
import Avatar from "./Avatar";
import { useSession } from "@/lib/session";
import { ROLE_LABELS } from "@/lib/labels";
import type { UserRole } from "@class-platform/shared";

const ROLE_BADGE_CLASS: Record<UserRole, string> = {
  STUDENT: "bg-sky-100 text-sky-700",
  INSTRUCTOR: "bg-violet-100 text-violet-700",
  ADMIN: "bg-rose-100 text-rose-700"
};

export default function Navbar() {
  const { user, loading, logout } = useSession();
  const pathname = usePathname();

  const links: { href: string; label: string; show: boolean }[] = [
    { href: "/", label: "课程广场", show: true },
    { href: "/my-learning", label: "我的学习", show: !!user },
    { href: "/instructor", label: "讲师工作台", show: user?.role === "INSTRUCTOR" || user?.role === "ADMIN" },
    { href: "/admin/users", label: "管理后台", show: user?.role === "ADMIN" }
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <nav className="mx-auto flex h-14 max-w-7xl items-center gap-6 px-4">
        <Link href="/" className="flex items-center gap-2 font-bold text-slate-900">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600 text-white">
            <GraduationCap className="h-5 w-5" />
          </span>
          云课堂
        </Link>

        <div className="hidden items-center gap-1 md:flex">
          {links
            .filter((l) => l.show)
            .map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={`rounded-md px-3 py-1.5 text-sm transition-colors ${
                  pathname === l.href || pathname.startsWith(l.href + "/")
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {l.label}
              </Link>
            ))}
        </div>

        <div className="ml-auto flex items-center gap-3">
          {loading ? (
            <div className="h-9 w-24 animate-pulse rounded-full bg-slate-100" />
          ) : user ? (
            <div className="flex items-center gap-3">
              <Link href="/my-learning" className="flex items-center gap-2.5 group">
                <Avatar name={user.name} avatarUrl={user.avatarUrl} />
                <span className="hidden sm:flex flex-col leading-tight">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-slate-800 group-hover:text-blue-700">
                    {user.name}
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_BADGE_CLASS[user.role]}`}>
                      {ROLE_LABELS[user.role]}
                    </span>
                  </span>
                  <span className="max-w-[240px] truncate text-xs text-slate-400">
                    {[user.oucUserType, ...(user.personTypes ?? [])].filter(Boolean).join(" · ") || user.email || "未同步身份信息"}
                  </span>
                </span>
              </Link>
              <button
                onClick={() => void logout()}
                title="退出登录"
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              href="/login"
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              <LogIn className="h-4 w-4" />
              登录
            </Link>
          )}
        </div>
      </nav>
      <div className="flex items-center gap-1 overflow-x-auto px-4 pb-2 md:hidden">
        {links
          .filter((l) => l.show)
          .map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-sm ${
                pathname === l.href ? "bg-blue-50 text-blue-700 font-medium" : "text-slate-600"
              }`}
            >
              {l.label}
            </Link>
          ))}
      </div>
    </header>
  );
}
