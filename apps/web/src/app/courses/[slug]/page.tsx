"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  BookmarkPlus,
  ChevronRight,
  CirclePlay,
  Clock3,
  Lock,
  PenLine,
  PlayCircle,
  Star,
  Users
} from "lucide-react";
import { apiGet, apiPost, ApiError } from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { LEVEL_LABELS } from "@/lib/labels";
import { useSession } from "@/lib/session";
import { Badge, CoverImage, EmptyState, Loading, Notice, RatingStars } from "@/components/ui";
import type { CourseDetail, CourseReviewBrief } from "@/lib/types";

export default function CourseDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, refresh } = useSession();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // 评价表单
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [reviewMsg, setReviewMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await apiGet<CourseDetail>(`/api/courses/${slug}`);
      setCourse(res);
    } catch (err) {
      setError(err instanceof ApiError && err.code === "NOT_FOUND" ? "课程不存在或已下架" : "课程详情加载失败");
    }
  }, [slug]);

  useEffect(() => {
    void load();
  }, [load]);

  async function joinCourse() {
    if (!course) return;
    if (!user) {
      router.push(`/login?redirect=/courses/${course.slug}`);
      return;
    }
    setJoining(true);
    try {
      await apiPost(`/api/courses/${course.id}/enroll`);
      await refresh();
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "加入课程失败");
    } finally {
      setJoining(false);
    }
  }

  function firstPlayableLessonId(): string | null {
    if (!course) return null;
    for (const chapter of course.chapters) {
      for (const lesson of chapter.lessons) {
        if (course.enrolled || lesson.isFreePreview) return lesson.id;
      }
    }
    return null;
  }

  function continueLessonId(): string | null {
    if (!course?.enrollment) return firstPlayableLessonId();
    return course.enrollment.lastLessonId ?? firstPlayableLessonId();
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!course || !comment.trim()) return;
    setSubmitting(true);
    setReviewMsg(null);
    try {
      await apiPost<{ reviews: CourseReviewBrief[] }>(`/api/courses/${course.id}/reviews`, {
        rating,
        comment: comment.trim()
      });
      setComment("");
      await load();
      setReviewMsg("评价提交成功，感谢你的反馈！");
    } catch (err) {
      setReviewMsg(err instanceof ApiError ? err.message : "提交失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  if (error) return <div className="mx-auto max-w-5xl px-4 py-16"><Notice tone="error" title="无法打开课程">{error}</Notice></div>;
  if (!course) return <Loading text="正在加载课程详情…" />;

  const enrolled = course.enrolled;
  const totalLessons = course.chapters.reduce((n, c) => n + c.lessons.length, 0);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      {/* 课程头部 */}
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <div className="grid gap-6 p-6 md:grid-cols-[300px_1fr] md:p-8">
          <div className="relative aspect-video overflow-hidden rounded-2xl">
            <CoverImage title={course.title} coverUrl={course.coverUrl} className="h-full w-full" />
          </div>
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-blue-50 text-blue-700">{course.category}</Badge>
              <Badge className="bg-violet-50 text-violet-700">{LEVEL_LABELS[course.level]}</Badge>
            </div>
            <h1 className="mt-3 text-2xl font-bold text-slate-900 md:text-3xl">{course.title}</h1>
            <p className="mt-2 text-slate-600">{course.summary}</p>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-500">
              <span className="flex items-center gap-1">
                <span className="text-slate-400">讲师</span>
                <span className="font-medium text-slate-700">{course.instructor?.name}</span>
              </span>
              <span className="flex items-center gap-1 text-amber-600">
                <RatingStars value={course.ratingAvg} />
                {course.ratingAvg.toFixed(1)}（{course.reviewCount} 条评价）
              </span>
              <span className="flex items-center gap-1">
                <Users className="h-4 w-4" /> {course.enrollmentCount} 人已加入
              </span>
              <span className="flex items-center gap-1">
                <PlayCircle className="h-4 w-4" /> {totalLessons} 课时 · {course.chapters.length} 章
              </span>
            </div>

            <div className="mt-auto flex flex-wrap items-center gap-3 pt-6">
              {enrolled ? (
                <>
                  {course.enrollment && (
                    <div className="w-full max-w-xs">
                      <div className="mb-1 flex justify-between text-xs text-slate-500">
                        <span>
                          学习进度：{course.enrollment.completedCount}/{course.enrollment.totalLessons} 课时
                        </span>
                        <span className="font-medium text-blue-700">{course.enrollment.progressPct}%</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500"
                          style={{ width: `${course.enrollment.progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}
                  <button
                    onClick={() => continueLessonId() && router.push(`/courses/${course.slug}/learn/${continueLessonId()}`)}
                    className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-6 py-2.5 font-medium text-white hover:bg-blue-700"
                  >
                    <CirclePlay className="h-5 w-5" />
                    {course.enrollment?.lastLessonId ? "继续学习" : "开始学习"}
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={() => void joinCourse()}
                    disabled={joining}
                    className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-6 py-2.5 font-medium text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <BookmarkPlus className="h-5 w-5" />
                    {joining ? "加入中…" : "立即加入学习"}
                  </button>
                  {firstPlayableLessonId() && (
                    <Link
                      href={`/courses/${course.slug}/learn/${firstPlayableLessonId()}`}
                      className="flex items-center gap-1.5 rounded-xl border border-blue-200 px-5 py-2.5 font-medium text-blue-700 hover:bg-blue-50"
                    >
                      <PlayCircle className="h-5 w-5" />
                      免费试看
                    </Link>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
        {/* 左：介绍 + 评价 */}
        <div className="flex flex-col gap-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">课程介绍</h2>
            {course.description ? (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{course.description}</div>
            ) : (
              <p className="text-sm text-slate-400">讲师暂未补充课程介绍</p>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="mb-4 text-lg font-semibold text-slate-900">
              课程评价 <span className="ml-1 text-sm font-normal text-slate-400">（{course.reviewCount} 条）</span>
            </h2>

            {enrolled && (
              <form onSubmit={submitReview} className="mb-6 rounded-xl bg-slate-50 p-4">
                <div className="mb-2 flex items-center gap-1.5">
                  <span className="text-sm text-slate-600">我的评分：</span>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setRating(i)}
                      aria-label={`${i} 星`}
                      className="p-0.5"
                    >
                      <Star className={`h-5 w-5 ${i <= rating ? "fill-amber-400 text-amber-400" : "fill-slate-200 text-slate-200"}`} />
                    </button>
                  ))}
                </div>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  rows={3}
                  maxLength={2000}
                  placeholder="分享这门课的学习体验、内容质量或改进建议…"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                />
                <div className="mt-2 flex items-center justify-between">
                  {reviewMsg && <span className="text-xs text-slate-500">{reviewMsg}</span>}
                  <button
                    type="submit"
                    disabled={submitting || !comment.trim()}
                    className="ml-auto flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <PenLine className="h-4 w-4" />
                    {submitting ? "提交中…" : "发表评价"}
                  </button>
                </div>
              </form>
            )}

            {course.reviews.length === 0 ? (
              <EmptyState text="还没有评价，学完后来分享你的看法吧" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {course.reviews.map((review) => (
                  <li key={review.id} className="py-4">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-slate-800">{review.user?.name ?? "匿名用户"}</span>
                      <RatingStars value={review.rating} />
                      <span className="ml-auto text-xs text-slate-400">{formatRelativeTime(review.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{review.comment}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* 右：章节目录 */}
        <aside className="rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-20 lg:self-start">
          <h2 className="mb-3 text-lg font-semibold text-slate-900">章节目录</h2>
          <div className="max-h-[560px] space-y-4 overflow-y-auto pr-1">
            {course.chapters.length === 0 && <EmptyState text="讲师正在编排课程内容" />}
            {course.chapters.map((chapter, ci) => (
              <div key={chapter.id}>
                <div className="mb-1.5 flex items-center gap-2 font-medium text-slate-800">
                  <span className="flex h-5 w-5 items-center justify-center rounded bg-blue-50 text-xs font-semibold text-blue-700">
                    {ci + 1}
                  </span>
                  {chapter.title}
                </div>
                <ul className="space-y-0.5">
                  {chapter.lessons.map((lesson) => {
                    const canWatch = enrolled || lesson.isFreePreview;
                    const href = `/courses/${course.slug}/learn/${lesson.id}`;
                    const content = (
                      <>
                        {canWatch ? (
                          <PlayCircle className="h-4 w-4 shrink-0 text-blue-500" />
                        ) : (
                          <Lock className="h-4 w-4 shrink-0 text-slate-300" />
                        )}
                        <span className="min-w-0 flex-1 truncate">{lesson.title}</span>
                        {lesson.isFreePreview && (
                          <Badge className="bg-emerald-50 text-emerald-700">免费试看</Badge>
                        )}
                        {lesson.isCompleted && (
                          <span className="text-xs font-medium text-emerald-600">已完成</span>
                        )}
                        <span className="flex items-center gap-0.5 text-xs text-slate-400">
                          <Clock3 className="h-3 w-3" />
                          {formatDuration(lesson.durationSec)}
                        </span>
                      </>
                    );
                    return (
                      <li key={lesson.id}>
                        {canWatch ? (
                          <Link
                            href={href}
                            className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-600 hover:bg-blue-50 hover:text-blue-800"
                          >
                            {content}
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                          </Link>
                        ) : (
                          <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-slate-400">
                            {content}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
