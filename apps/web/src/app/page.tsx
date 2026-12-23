"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Search, Users, Star, Clock3, PlayCircle } from "lucide-react";
import { apiGet, ApiError } from "@/lib/api";
import { formatDurationCN } from "@/lib/format";
import { COURSE_CATEGORIES, LEVEL_LABELS, LEVEL_OPTIONS, SORT_OPTIONS } from "@/lib/labels";
import { CoverImage, EmptyState, Loading } from "@/components/ui";
import type { CourseQueryResult, CourseSummary } from "@/lib/types";

const PAGE_SIZE = 12;

export default function CoursePlazaPage() {
  const [q, setQ] = useState("");
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState("");
  const [level, setLevel] = useState("");
  const [sort, setSort] = useState<"latest" | "popular" | "rating">("latest");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CourseQueryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchCourses = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiGet<CourseQueryResult>("/api/courses", {
        q: keyword || undefined,
        category: category || undefined,
        level: level || undefined,
        sort,
        page,
        pageSize: PAGE_SIZE
      });
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "课程加载失败，请稍后重试");
    } finally {
      setLoading(false);
    }
  }, [keyword, category, level, sort, page]);

  useEffect(() => {
    void fetchCourses();
  }, [fetchCourses]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setKeyword(q.trim());
    setPage(1);
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* 顶部横幅 */}
      <section className="mb-8 rounded-3xl bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 px-8 py-10 text-white shadow-lg shadow-indigo-600/20">
        <h1 className="text-3xl font-bold tracking-wide">云课堂 · 课程广场</h1>
        <p className="mt-2 max-w-2xl text-blue-100">
          精选 IT 技术与通识课程，支持 HLS 自适应码流播放、断点续播与课堂笔记。选择一门课程，开始你的学习之旅。
        </p>
        <form onSubmit={submitSearch} className="mt-6 flex max-w-xl items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索课程关键词，如「机器学习」「数据结构」"
              className="w-full rounded-xl border-0 bg-white/95 py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-inner outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-white/60"
            />
          </div>
          <button type="submit" className="rounded-xl bg-slate-900/80 px-5 py-2.5 text-sm font-medium text-white hover:bg-slate-900">
            搜索
          </button>
        </form>
      </section>

      {/* 筛选栏 */}
      <section className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            onClick={() => {
              setCategory("");
              setPage(1);
            }}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              category === "" ? "bg-blue-600 text-white font-medium" : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
            }`}
          >
            全部分类
          </button>
          {COURSE_CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => {
                setCategory(c);
                setPage(1);
              }}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                category === c ? "bg-blue-600 text-white font-medium" : "bg-white text-slate-600 hover:bg-slate-100 border border-slate-200"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <select
            value={level}
            onChange={(e) => {
              setLevel(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
            aria-label="难度筛选"
          >
            <option value="">全部难度</option>
            {LEVEL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as "latest" | "popular" | "rating");
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700"
            aria-label="排序方式"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {loading ? (
        <Loading text="正在加载课程…" />
      ) : data && data.items.length === 0 ? (
        <EmptyState text="没有符合条件的课程，换个关键词试试吧" />
      ) : data ? (
        <>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.items.map((course) => (
              <CourseCard key={course.id} course={course} />
            ))}
          </div>
          {totalPages > 1 && (
            <div className="mt-8 flex items-center justify-center gap-3">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> 上一页
              </button>
              <span className="text-sm text-slate-500">
                第 {data.page} / {totalPages} 页 · 共 {data.total} 门课程
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 disabled:opacity-40"
              >
                下一页 <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

function CourseCard({ course }: { course: CourseSummary }) {
  return (
    <Link
      href={`/courses/${course.slug}`}
      className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-video overflow-hidden">
        <CoverImage title={course.title} coverUrl={course.coverUrl} className="h-full w-full transition group-hover:scale-105" />
        <span className="absolute left-2.5 top-2.5 rounded-full bg-black/45 px-2 py-0.5 text-xs text-white backdrop-blur">
          {LEVEL_LABELS[course.level]}
        </span>
        <span className="absolute bottom-2.5 right-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-xs text-white backdrop-blur">
          <PlayCircle className="h-3.5 w-3.5" />
          {course.lessonCount} 课时
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        <h3 className="line-clamp-1 font-semibold text-slate-900 group-hover:text-blue-700">{course.title}</h3>
        <p className="line-clamp-2 min-h-9 text-xs leading-relaxed text-slate-500">{course.summary}</p>
        <div className="mt-auto flex items-center justify-between pt-2 text-xs text-slate-500">
          <span className="truncate text-slate-600">{course.instructor?.name ?? "未知讲师"}</span>
          <span className="flex items-center gap-2.5">
            <span className="flex items-center gap-0.5 text-amber-600">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
              {course.ratingAvg.toFixed(1)}
            </span>
            <span className="flex items-center gap-0.5">
              <Users className="h-3.5 w-3.5" />
              {course.enrollmentCount}
            </span>
          </span>
        </div>
        <div className="flex items-center gap-1 border-t border-slate-100 pt-2 text-xs text-slate-400">
          <Clock3 className="h-3.5 w-3.5" />
          总时长 {formatDurationCN(course.totalDurationSec)}
          <span className="ml-auto">{course.category}</span>
        </div>
      </div>
    </Link>
  );
}
