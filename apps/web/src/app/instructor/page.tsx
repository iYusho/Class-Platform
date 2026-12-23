"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Eye, Loader2, PlusCircle, Send } from "lucide-react";
import { apiGet, apiPatch, apiPost, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { LEVEL_OPTIONS, STATUS_BADGE_CLASS, STATUS_LABELS } from "@/lib/labels";
import { useSession } from "@/lib/session";
import { Badge, EmptyState, Loading, Notice } from "@/components/ui";
import type { CourseStatus } from "@class-platform/shared";
import type { CourseSummary } from "@/lib/types";

const CREATE_FORM_DEFAULTS = {
  title: "",
  slug: "",
  summary: "",
  category: "计算机基础",
  level: "BEGINNER" as "BEGINNER" | "INTERMEDIATE" | "ADVANCED"
};

export default function InstructorPage() {
  const { user, loading: sessionLoading } = useSession();
  const router = useRouter();
  const [courses, setCourses] = useState<CourseSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState(CREATE_FORM_DEFAULTS);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    if (!user || (user.role !== "INSTRUCTOR" && user.role !== "ADMIN")) return;
    apiGet<{ items: CourseSummary[] }>("/api/instructor/courses")
      .then((res) => setCourses(res.items))
      .catch((err) => setError(err instanceof ApiError ? err.message : "课程列表加载失败"));
  }, [user]);

  if (sessionLoading) return <Loading />;
  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="info" title="请先登录">
          讲师工作台需要登录后访问。
        </Notice>
      </div>
    );
  }
  if (user.role !== "INSTRUCTOR" && user.role !== "ADMIN") {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="warn" title="需要讲师权限">
          你的当前角色是学员。如需开课，请联系平台管理员在「管理后台」将你授权为讲师。
        </Notice>
      </div>
    );
  }

  async function createCourse(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {
        title: form.title.trim(),
        summary: form.summary.trim(),
        category: form.category.trim() || "计算机基础",
        level: form.level
      };
      if (form.slug.trim()) payload.slug = form.slug.trim();
      const created = await apiPost<{ id: string }>("/api/instructor/courses", payload);
      router.push(`/instructor/courses/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "创建课程失败");
    } finally {
      setCreating(false);
    }
  }

  async function changeStatus(course: CourseSummary, status: CourseStatus) {
    setError(null);
    try {
      await apiPatch(`/api/instructor/courses/${course.id}`, { status });
      setCourses((prev) => prev?.map((c) => (c.id === course.id ? { ...c, status } : c)) ?? null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "状态更新失败");
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex items-center gap-3">
        <h1 className="text-2xl font-bold text-slate-900">讲师工作台</h1>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="ml-auto flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
        >
          <PlusCircle className="h-4 w-4" />
          {showForm ? "收起创建表单" : "创建课程"}
        </button>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {showForm && (
        <form onSubmit={createCourse} className="mb-6 grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm text-slate-600">课程标题 *</label>
            <input
              required
              minLength={2}
              maxLength={160}
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="如：深度学习入门与实战"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-sm text-slate-600">URL Slug（小写字母/数字/连字符，留空自动生成）</label>
            <input
              value={form.slug}
              onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
              pattern="[a-z0-9\-]*"
              placeholder="deep-learning-101"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-sm text-slate-600">分类</label>
              <input
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm text-slate-600">难度</label>
              <select
                value={form.level}
                onChange={(e) => setForm((f) => ({ ...f, level: e.target.value as typeof form.level }))}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
              >
                {LEVEL_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-sm text-slate-600">课程简介 *</label>
            <textarea
              required
              maxLength={500}
              rows={2}
              value={form.summary}
              onChange={(e) => setForm((f) => ({ ...f, summary: e.target.value }))}
              placeholder="一句话介绍这门课的价值与适合人群"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60 sm:col-span-2"
          >
            {creating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {creating ? "创建中…" : "创建课程（默认草稿）"}
          </button>
        </form>
      )}

      {courses === null ? (
        <Loading text="正在加载我的课程…" />
      ) : courses.length === 0 ? (
        <EmptyState text="还没有课程，点击右上角「创建课程」开始" />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">课程</th>
                <th className="px-4 py-3 font-medium">状态</th>
                <th className="hidden px-4 py-3 font-medium md:table-cell">学员 / 课时</th>
                <th className="hidden px-4 py-3 font-medium lg:table-cell">更新时间</th>
                <th className="px-4 py-3 font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courses.map((course) => (
                <tr key={course.id} className="hover:bg-slate-50/60">
                  <td className="max-w-xs px-4 py-3">
                    <Link href={`/instructor/courses/${course.id}`} className="font-medium text-slate-800 hover:text-blue-700">
                      {course.title}
                    </Link>
                    <p className="mt-0.5 truncate text-xs text-slate-400">/{course.slug}</p>
                  </td>
                  <td className="px-4 py-3">
                    {course.status && <Badge className={STATUS_BADGE_CLASS[course.status]}>{STATUS_LABELS[course.status]}</Badge>}
                  </td>
                  <td className="hidden px-4 py-3 text-slate-500 md:table-cell">
                    {course.enrollmentCount} 学员 · {course.lessonCount} 课时
                  </td>
                  <td className="hidden px-4 py-3 text-xs text-slate-400 lg:table-cell">{formatDateTime(course.createdAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5">
                      <Link
                        href={`/instructor/courses/${course.id}`}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-100"
                      >
                        编辑
                      </Link>
                      {course.status !== "PUBLISHED" && (
                        <button
                          onClick={() => void changeStatus(course, "PUBLISHED")}
                          className="flex items-center gap-0.5 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs text-white hover:bg-emerald-700"
                        >
                          <Eye className="h-3 w-3" /> 发布
                        </button>
                      )}
                      {course.status === "PUBLISHED" && (
                        <button
                          onClick={() => void changeStatus(course, "ARCHIVED")}
                          className="flex items-center gap-0.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-500 hover:bg-slate-100"
                        >
                          <Archive className="h-3 w-3" /> 归档
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
