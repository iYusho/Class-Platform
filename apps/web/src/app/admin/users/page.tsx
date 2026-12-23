"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Loader2, Search, ShieldCheck, UserCog, Users } from "lucide-react";
import { apiGet, apiPatch, apiPost, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { ROLE_LABELS, ROLE_OPTIONS } from "@/lib/labels";
import { useSession } from "@/lib/session";
import Avatar from "@/components/Avatar";
import { Badge, EmptyState, Loading, Notice } from "@/components/ui";
import type { UserRole } from "@class-platform/shared";
import type { AdminUserBrief, IamPerson } from "@/lib/types";

const PAGE_SIZE = 20;
const IAM_FIELDS = [
  { value: "student_no", label: "学工号" },
  { value: "email", label: "邮箱" },
  { value: "keycloak_sub", label: "Keycloak Subject" },
  { value: "name", label: "姓名" }
] as const;

export default function AdminUsersPage() {
  const { user, loading: sessionLoading } = useSession();
  const [users, setUsers] = useState<AdminUserBrief[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [keyword, setKeyword] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // IAM 检索面板
  const [iamField, setIamField] = useState<(typeof IAM_FIELDS)[number]["value"]>("student_no");
  const [iamQuery, setIamQuery] = useState("");
  const [iamResults, setIamResults] = useState<IamPerson[] | null>(null);
  const [iamSearching, setIamSearching] = useState(false);
  const [iamError, setIamError] = useState<string | null>(null);
  const [preauthorized, setPreauthorized] = useState<string[]>([]);

  const isAdmin = user?.role === "ADMIN";

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setError(null);
    try {
      const res = await apiGet<{ items: AdminUserBrief[]; total: number }>("/api/admin/users", {
        q: keyword || undefined,
        role: roleFilter || undefined,
        page,
        pageSize: PAGE_SIZE
      });
      setUsers(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "用户列表加载失败");
    }
  }, [isAdmin, keyword, roleFilter, page]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function changeRole(target: AdminUserBrief, role: UserRole) {
    setError(null);
    setUpdatingId(target.id);
    try {
      await apiPatch(`/api/admin/users/${target.id}/role`, { role });
      setUsers((prev) => prev?.map((u) => (u.id === target.id ? { ...u, role } : u)) ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "角色修改失败");
      await loadUsers();
    } finally {
      setUpdatingId(null);
    }
  }

  async function searchIam() {
    if (!iamQuery.trim()) return;
    setIamSearching(true);
    setIamError(null);
    try {
      const res = await apiGet<{ items: IamPerson[] }>("/api/admin/iam/people/search", {
        field: iamField,
        q: iamQuery.trim()
      });
      setIamResults(res.items);
    } catch (err) {
      setIamError(err instanceof ApiError ? err.message : "IAM 检索失败");
      setIamResults([]);
    } finally {
      setIamSearching(false);
    }
  }

  async function preauthorize(person: IamPerson) {
    setIamError(null);
    try {
      await apiPost("/api/admin/iam/instructors/preauthorize", {
        personId: person.personId,
        name: person.name,
        email: person.email ?? undefined,
        oucId: person.oucId ?? undefined,
        oucUserType: person.oucUserType ?? undefined,
        personTypes: person.personTypes ?? undefined
      });
      setPreauthorized((p) => [...p, person.personId]);
      await loadUsers();
    } catch (err) {
      setIamError(err instanceof ApiError ? err.message : "预授权失败");
    }
  }

  if (sessionLoading) return <Loading />;
  if (!user || user.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="warn" title="需要管理员权限">
          该页面仅平台管理员可访问。
          {!user && (
            <Link href="/login?redirect=/admin/users" className="ml-2 text-blue-600 hover:underline">
              去登录
            </Link>
          )}
        </Notice>
      </div>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <UserCog className="h-7 w-7 text-blue-600" />
        <h1 className="text-2xl font-bold text-slate-900">用户与授权管理</h1>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        {/* 用户列表 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setKeyword(q.trim());
              setPage(1);
            }}
            className="mb-4 flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜索姓名 / 邮箱 / 学工号"
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
              aria-label="按角色筛选"
            >
              <option value="">全部角色</option>
              {ROLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button type="submit" className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">
              搜索
            </button>
          </form>

          {users === null ? (
            <Loading text="正在加载用户…" />
          ) : users.length === 0 ? (
            <EmptyState text="没有匹配的用户" />
          ) : (
            <>
              <ul className="divide-y divide-slate-100">
                {users.map((u) => (
                  <li key={u.id} className="flex items-center gap-3 py-3">
                    <Avatar name={u.name} avatarUrl={u.avatarUrl} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium text-slate-800">{u.name}</span>
                        <Badge className={u.role === "ADMIN" ? "bg-rose-100 text-rose-700" : u.role === "INSTRUCTOR" ? "bg-violet-100 text-violet-700" : "bg-sky-100 text-sky-700"}>
                          {ROLE_LABELS[u.role]}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-xs text-slate-400">
                        {[u.oucId, u.oucUserType, ...(u.personTypes ?? []), u.email].filter(Boolean).join(" · ") || "无身份信息"}
                      </p>
                    </div>
                    <div className="relative shrink-0">
                      {updatingId === u.id && <Loader2 className="absolute right-8 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-slate-400" />}
                      <select
                        value={u.role}
                        disabled={u.id === user.id}
                        onChange={(e) => void changeRole(u, e.target.value as UserRole)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-blue-400 disabled:opacity-50"
                        aria-label={`${u.name} 的角色`}
                      >
                        {ROLE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </li>
                ))}
              </ul>
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-center gap-3 text-sm text-slate-500">
                  <button
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  第 {page} / {totalPages} 页 · 共 {total} 人
                  <button
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* IAM 预授权面板 */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:sticky lg:top-20 lg:self-start">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            IAM 人员检索
          </h2>
          <p className="mb-4 mt-1 text-xs text-slate-400">
            从 ITStudio IAM 目录检索人员，一键预授权为平台讲师（本地角色，不影响 IAM 侧身份）
          </p>

          <div className="space-y-2">
            <select
              value={iamField}
              onChange={(e) => setIamField(e.target.value as typeof iamField)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
            >
              {IAM_FIELDS.map((f) => (
                <option key={f.value} value={f.value}>
                  按{f.label}检索
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                value={iamQuery}
                onChange={(e) => setIamQuery(e.target.value)}
                placeholder={iamField === "student_no" ? "如 2023011234" : "输入检索关键词"}
                className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
              <button
                onClick={() => void searchIam()}
                disabled={iamSearching || !iamQuery.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {iamSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Users className="h-4 w-4" />}
                检索
              </button>
            </div>
          </div>

          {iamError && <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{iamError}</div>}

          {iamResults !== null && (
            <ul className="mt-4 space-y-2">
              {iamResults.length === 0 ? (
                <EmptyState text="IAM 目录中未找到匹配人员" />
              ) : (
                iamResults.map((person) => (
                  <li key={person.personId} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center gap-2">
                      <Avatar name={person.name} avatarUrl={null} size="sm" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-800">{person.name}</p>
                        <p className="truncate text-xs text-slate-400">
                          {[person.oucId, person.oucUserType, person.email].filter(Boolean).join(" · ") || "无附加信息"}
                        </p>
                      </div>
                      <button
                        onClick={() => void preauthorize(person)}
                        disabled={preauthorized.includes(person.personId)}
                        className="shrink-0 rounded-lg bg-violet-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-60"
                      >
                        {preauthorized.includes(person.personId) ? "已授权" : "预授权为讲师"}
                      </button>
                    </div>
                    {person.personTypes && person.personTypes.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {person.personTypes.map((t) => (
                          <Badge key={t}>{t}</Badge>
                        ))}
                      </div>
                    )}
                  </li>
                ))
              )}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
