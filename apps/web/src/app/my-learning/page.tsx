"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CirclePlay, Clock3, GraduationCap } from "lucide-react";
import { apiGet, ApiError } from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { LEVEL_LABELS } from "@/lib/labels";
import { useSession } from "@/lib/session";
import { CoverImage, EmptyState, Loading, Notice, ProgressBar } from "@/components/ui";
import type { EnrollmentWithCourse } from "@/lib/types";

export default function MyLearningPage() {
  const { user, loading: sessionLoading } = useSession();
  const [enrollments, setEnrollments] = useState<EnrollmentWithCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setEnrollments(null);
      return;
    }
    apiGet<{ items: EnrollmentWithCourse[] }>("/api/me/enrollments")
      .then((res) => setEnrollments(res.items))
      .catch((err) => setError(err instanceof ApiError ? err.message : "学习记录加载失败"));
  }, [user]);

  if (sessionLoading) return <Loading />;
  if (!user) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice
          tone="info"
          title="登录后查看我的学习"
          action={
            <Link href="/login?redirect=/my-learning" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white">
              去登录
            </Link>
          }
        >
          登录后可以查看已选课程、学习进度与最近观看记录。
        </Notice>
      </div>
    );
  }

  const completed = enrollments?.reduce((n, e) => n + e.completedCount, 0) ?? 0;
  const totalLessons = enrollments?.reduce((n, e) => n + e.totalLessons, 0) ?? 0;
  const overallPct = totalLessons > 0 ? Math.round((completed / totalLessons) * 100) : 0;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <GraduationCap className="h-7 w-7 text-blue-600" />
        <h1 className="text-2xl font-bold text-slate-900">我的学习中心</h1>
        {enrollments && enrollments.length > 0 && (
          <div className="ml-auto flex min-w-56 items-center gap-3">
            <ProgressBar pct={overallPct} className="w-40" />
            <span className="text-sm text-slate-600">
              总进度 <span className="font-semibold text-blue-700">{overallPct}%</span>
              <span className="ml-1 text-xs text-slate-400">
                （{completed}/{totalLessons} 课时）
              </span>
            </span>
          </div>
        )}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {enrollments === null ? (
        <Loading text="正在加载学习记录…" />
      ) : enrollments.length === 0 ? (
        <EmptyState text="还没有加入任何课程，去课程广场逛逛吧" />
      ) : (
        <div className="space-y-4">
          {enrollments.map((enrollment) => {
            const course = enrollment.course;
            const continueHref = enrollment.lastLessonId
              ? `/courses/${course.slug}/learn/${enrollment.lastLessonId}`
              : `/courses/${course.slug}`;
            return (
              <div
                key={enrollment.id}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row"
              >
                <Link href={`/courses/${course.slug}`} className="shrink-0 overflow-hidden rounded-xl sm:w-52">
                  <CoverImage title={course.title} coverUrl={course.coverUrl} className="aspect-video w-full" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start gap-2">
                    <Link href={`/courses/${course.slug}`} className="min-w-0 flex-1">
                      <h2 className="truncate font-semibold text-slate-900 hover:text-blue-700">{course.title}</h2>
                    </Link>
                    <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                      {LEVEL_LABELS[course.level]}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-1 text-sm text-slate-500">
                    {course.instructor?.name} · {course.lessonCount} 课时
                  </p>
                  <div className="mt-3 flex items-center gap-3">
                    <ProgressBar pct={enrollment.progressPct} className="flex-1" />
                    <span className="text-sm font-semibold text-blue-700">{enrollment.progressPct}%</span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>
                      已完成 {enrollment.completedCount}/{enrollment.totalLessons} 课时
                    </span>
                    {enrollment.lastLearnedAt && (
                      <span className="flex items-center gap-1">
                        <Clock3 className="h-3 w-3" />
                        最近学习 {formatRelativeTime(enrollment.lastLearnedAt)}
                      </span>
                    )}
                    <Link
                      href={continueHref}
                      className="ml-auto flex items-center gap-1 rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      <CirclePlay className="h-3.5 w-3.5" />
                      继续观看
                      {enrollment.lastPositionSec ? `（${formatDuration(enrollment.lastPositionSec)}）` : ""}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
