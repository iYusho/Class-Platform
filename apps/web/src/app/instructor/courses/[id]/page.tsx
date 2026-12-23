"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowDown,
  ArrowUp,
  Eye,
  Loader2,
  Paperclip,
  Plus,
  Save,
  Send,
  Trash2,
  X
} from "lucide-react";
import { apiDelete, apiGet, apiPatch, apiPost, ApiError } from "@/lib/api";
import { LEVEL_LABELS, LEVEL_OPTIONS, STATUS_BADGE_CLASS, STATUS_LABELS } from "@/lib/labels";
import { useSession } from "@/lib/session";
import { Badge, EmptyState, Loading, Notice } from "@/components/ui";
import MediaPanel from "@/components/MediaPanel";
import type { CourseStatus } from "@class-platform/shared";
import type { ChapterBrief, CourseDetail, LessonBrief, MediaAssetBrief } from "@/lib/types";

export default function InstructorCoursePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, loading: sessionLoading } = useSession();
  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [assets, setAssets] = useState<MediaAssetBrief[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({ title: "", summary: "", description: "", category: "", level: "BEGINNER" as "BEGINNER" | "INTERMEDIATE" | "ADVANCED" });
  const [newChapterTitle, setNewChapterTitle] = useState("");
  const [lessonForms, setLessonForms] = useState<Record<string, { open: boolean; title: string; isFreePreview: boolean; mediaAssetId: string }>>({});

  const load = useCallback(async () => {
    try {
      const res = await apiGet<CourseDetail>(`/api/courses/${id}`);
      setCourse(res);
      setEditForm({
        title: res.title,
        summary: res.summary,
        description: res.description,
        category: res.category,
        level: res.level
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "课程加载失败");
    }
  }, [id]);

  useEffect(() => {
    if (user) void load();
  }, [load, user]);

  const readyAssets = useMemo(() => assets.filter((a) => a.status === "READY"), [assets]);

  if (sessionLoading) return <Loading />;
  if (!user || (user.role !== "INSTRUCTOR" && user.role !== "ADMIN")) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="warn" title="需要讲师权限">请先登录讲师账号。</Notice>
      </div>
    );
  }
  if (error && !course) {
    return <div className="mx-auto max-w-lg px-4 py-16"><Notice tone="error" title="加载失败">{error}</Notice></div>;
  }
  if (!course) return <Loading text="正在加载课程…" />;

  async function run(action: () => Promise<unknown>, successMessage?: string) {
    setError(null);
    setMessage(null);
    try {
      await action();
      if (successMessage) setMessage(successMessage);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "操作失败，请重试");
    }
  }

  async function saveCourseInfo() {
    setSaving(true);
    await run(
      () =>
        apiPatch(`/api/instructor/courses/${course!.id}`, {
          title: editForm.title.trim(),
          summary: editForm.summary.trim(),
          description: editForm.description,
          category: editForm.category.trim(),
          level: editForm.level
        }),
      "课程信息已保存"
    );
    setSaving(false);
  }

  async function changeStatus(status: CourseStatus) {
    await run(() => apiPatch(`/api/instructor/courses/${course!.id}`, { status }), `课程状态已更新为「${STATUS_LABELS[status]}」`);
  }

  async function moveChapter(chapter: ChapterBrief, dir: -1 | 1) {
    const chapters = course!.chapters;
    const idx = chapters.findIndex((c) => c.id === chapter.id);
    const target = idx + dir;
    if (target < 0 || target >= chapters.length) return;
    const reordered = [...chapters];
    [reordered[idx], reordered[target]] = [reordered[target], reordered[idx]];
    await run(() =>
      Promise.all([
        apiPatch(`/api/instructor/chapters/${reordered[target].id}`, { sortOrder: idx }),
        apiPatch(`/api/instructor/chapters/${reordered[idx].id}`, { sortOrder: target })
      ])
    );
  }

  async function moveLesson(chapter: ChapterBrief, lesson: LessonBrief, dir: -1 | 1) {
    const lessons = chapter.lessons;
    const idx = lessons.findIndex((l) => l.id === lesson.id);
    const target = idx + dir;
    if (target < 0 || target >= lessons.length) return;
    await run(() =>
      Promise.all([
        apiPatch(`/api/instructor/lessons/${lessons[target].id}`, { sortOrder: idx }),
        apiPatch(`/api/instructor/lessons/${lessons[idx].id}`, { sortOrder: target })
      ])
    );
  }

  async function addChapter(e: React.FormEvent) {
    e.preventDefault();
    if (!newChapterTitle.trim()) return;
    await run(() => apiPost(`/api/instructor/courses/${course!.id}/chapters`, { title: newChapterTitle.trim() }));
    setNewChapterTitle("");
  }

  function openLessonForm(chapterId: string) {
    setLessonForms((f) => ({ ...f, [chapterId]: { open: true, title: "", isFreePreview: false, mediaAssetId: "" } }));
  }

  async function addLesson(chapterId: string) {
    const form = lessonForms[chapterId];
    if (!form?.title.trim()) return;
    await run(() =>
      apiPost(`/api/instructor/chapters/${chapterId}/lessons`, {
        title: form.title.trim(),
        isFreePreview: form.isFreePreview,
        mediaAssetId: form.mediaAssetId || undefined
      })
    );
    setLessonForms((f) => ({ ...f, [chapterId]: { open: false, title: "", isFreePreview: false, mediaAssetId: "" } }));
  }

  async function toggleFreePreview(lesson: LessonBrief) {
    await run(() => apiPatch(`/api/instructor/lessons/${lesson.id}`, { isFreePreview: !lesson.isFreePreview }));
  }

  async function bindMedia(lesson: LessonBrief, mediaAssetId: string) {
    await run(
      () =>
        apiPatch(`/api/instructor/lessons/${lesson.id}`, {
          mediaAssetId: mediaAssetId || null
        }),
      mediaAssetId ? "已绑定媒体" : "已解除媒体绑定"
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/instructor" className="flex items-center gap-1 text-sm text-slate-500 hover:text-blue-700">
          <ArrowLeft className="h-4 w-4" /> 工作台
        </Link>
        <h1 className="min-w-0 truncate text-2xl font-bold text-slate-900">{course.title}</h1>
        {course.status && <Badge className={STATUS_BADGE_CLASS[course.status]}>{STATUS_LABELS[course.status]}</Badge>}
        <span className="text-sm text-slate-400">{LEVEL_LABELS[course.level]} · /{course.slug}</span>
        <div className="ml-auto flex items-center gap-2">
          {course.status !== "PUBLISHED" && (
            <button
              onClick={() => void changeStatus("PUBLISHED")}
              className="flex items-center gap-1 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700"
            >
              <Send className="h-4 w-4" /> 发布课程
            </button>
          )}
          {course.status === "PUBLISHED" && (
            <>
              <Link
                href={`/courses/${course.slug}`}
                className="flex items-center gap-1 rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-600 hover:bg-slate-100"
              >
                <Eye className="h-4 w-4" /> 预览
              </Link>
              <button
                onClick={() => void changeStatus("ARCHIVED")}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-500 hover:bg-slate-100"
              >
                归档
              </button>
            </>
          )}
          {course.status === "PUBLISHED" && (
            <button onClick={() => void changeStatus("DRAFT")} className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm text-slate-500 hover:bg-slate-100">
              转为草稿
            </button>
          )}
        </div>
      </div>

      {error && <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {message && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div>}

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-6">
          {/* 基本信息 */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">课程信息</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm text-slate-600">标题</label>
                <input
                  value={editForm.title}
                  onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm text-slate-600">分类</label>
                <input
                  value={editForm.category}
                  onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div>
                <label className="mb-1 block text-sm text-slate-600">难度</label>
                <select
                  value={editForm.level}
                  onChange={(e) => setEditForm((f) => ({ ...f, level: e.target.value as typeof editForm.level }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                >
                  {LEVEL_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm text-slate-600">简介</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={editForm.summary}
                  onChange={(e) => setEditForm((f) => ({ ...f, summary: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-sm text-slate-600">详细介绍（支持换行）</label>
                <textarea
                  rows={5}
                  value={editForm.description}
                  onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                />
              </div>
            </div>
            <button
              onClick={() => void saveCourseInfo()}
              disabled={saving}
              className="mt-3 flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              保存课程信息
            </button>
          </section>

          {/* 章节管理 */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="mb-3 text-lg font-semibold text-slate-900">章节与课时</h2>
            {course.chapters.length === 0 && <EmptyState text="还没有章节，先添加第一章" />}
            <ul className="space-y-4">
              {course.chapters.map((chapter, ci) => (
                <li key={chapter.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-blue-100 text-xs font-semibold text-blue-700">
                      {ci + 1}
                    </span>
                    <input
                      defaultValue={chapter.title}
                      onBlur={(e) => {
                        if (e.target.value.trim() && e.target.value.trim() !== chapter.title) {
                          void run(() => apiPatch(`/api/instructor/chapters/${chapter.id}`, { title: e.target.value.trim() }));
                        }
                      }}
                      className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-slate-800 outline-none hover:border-slate-200 focus:border-blue-400 focus:bg-white"
                    />
                    <div className="flex shrink-0 items-center gap-1">
                      <button onClick={() => void moveChapter(chapter, -1)} disabled={ci === 0} className="rounded p-1.5 text-slate-400 hover:bg-slate-200 disabled:opacity-30" title="上移">
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => void moveChapter(chapter, 1)} disabled={ci === course.chapters.length - 1} className="rounded p-1.5 text-slate-400 hover:bg-slate-200 disabled:opacity-30" title="下移">
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => void run(() => apiDelete(`/api/instructor/chapters/${chapter.id}`))}
                        className="rounded p-1.5 text-rose-400 hover:bg-rose-50"
                        title="删除章"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* 课时列表 */}
                  <ul className="mt-2 space-y-1.5 pl-2">
                    {chapter.lessons.map((lesson, li) => (
                      <li key={lesson.id} className="rounded-lg bg-white px-2.5 py-2">
                        <div className="flex items-center gap-2">
                          <input
                            defaultValue={lesson.title}
                            onBlur={(e) => {
                              if (e.target.value.trim() && e.target.value.trim() !== lesson.title) {
                                void run(() => apiPatch(`/api/instructor/lessons/${lesson.id}`, { title: e.target.value.trim() }));
                              }
                            }}
                            className="min-w-0 flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-sm text-slate-700 outline-none hover:border-slate-200 focus:border-blue-400 focus:bg-white"
                          />
                          <button
                            onClick={() => void toggleFreePreview(lesson)}
                            className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium transition ${
                              lesson.isFreePreview ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                            }`}
                            title="切换免费试看"
                          >
                            {lesson.isFreePreview ? "试看" : "收费"}
                          </button>
                          <button onClick={() => void moveLesson(chapter, lesson, -1)} disabled={li === 0} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button onClick={() => void moveLesson(chapter, lesson, 1)} disabled={li === chapter.lessons.length - 1} className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30">
                            <ArrowDown className="h-3 w-3" />
                          </button>
                          <button onClick={() => void run(() => apiDelete(`/api/instructor/lessons/${lesson.id}`))} className="rounded p-1 text-rose-400 hover:bg-rose-50">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        {/* 绑定已转码媒体 */}
                        <label className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <Paperclip className="h-3 w-3 shrink-0" />
                          <select
                            value={lesson.mediaAssetId ?? ""}
                            onChange={(e) => void bindMedia(lesson, e.target.value)}
                            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs outline-none focus:border-blue-400"
                            aria-label="绑定媒体"
                          >
                            <option value="">未绑定媒体</option>
                            {readyAssets.map((asset) => (
                              <option key={asset.id} value={asset.id}>
                                {asset.filename}
                              </option>
                            ))}
                          </select>
                        </label>
                      </li>
                    ))}
                  </ul>

                  {/* 新建课时 */}
                  {lessonForms[chapter.id]?.open ? (
                    <div className="mt-2 rounded-lg border border-blue-200 bg-white p-3">
                      <input
                        autoFocus
                        value={lessonForms[chapter.id].title}
                        onChange={(e) => setLessonForms((f) => ({ ...f, [chapter.id]: { ...f[chapter.id], title: e.target.value } }))}
                        placeholder="课时标题，如：1.2 环境搭建"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
                      />
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <label className="flex items-center gap-1.5 text-xs text-slate-600">
                          <input
                            type="checkbox"
                            checked={lessonForms[chapter.id].isFreePreview}
                            onChange={(e) => setLessonForms((f) => ({ ...f, [chapter.id]: { ...f[chapter.id], isFreePreview: e.target.checked } }))}
                            className="h-3.5 w-3.5 accent-blue-600"
                          />
                          设为免费试看
                        </label>
                        <select
                          value={lessonForms[chapter.id].mediaAssetId}
                          onChange={(e) => setLessonForms((f) => ({ ...f, [chapter.id]: { ...f[chapter.id], mediaAssetId: e.target.value } }))}
                          className="min-w-0 max-w-[200px] flex-1 rounded border border-slate-200 bg-white px-2 py-1.5 text-xs outline-none focus:border-blue-400"
                          aria-label="绑定媒体"
                        >
                          <option value="">暂不绑定媒体</option>
                          {readyAssets.map((asset) => (
                            <option key={asset.id} value={asset.id}>
                              {asset.filename}
                            </option>
                          ))}
                        </select>
                        <button
                          onClick={() => void addLesson(chapter.id)}
                          disabled={!lessonForms[chapter.id].title.trim()}
                          className="ml-auto flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" /> 添加课时
                        </button>
                        <button
                          onClick={() => setLessonForms((f) => ({ ...f, [chapter.id]: { ...f[chapter.id], open: false } }))}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => openLessonForm(chapter.id)}
                      className="mt-2 flex items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-xs text-slate-500 hover:border-blue-400 hover:text-blue-700"
                    >
                      <Plus className="h-3 w-3" /> 新建课时
                    </button>
                  )}
                </li>
              ))}
            </ul>

            <form onSubmit={addChapter} className="mt-4 flex gap-2">
              <input
                value={newChapterTitle}
                onChange={(e) => setNewChapterTitle(e.target.value)}
                placeholder="新章节标题，如：第一章 基础概念"
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400"
              />
              <button
                type="submit"
                disabled={!newChapterTitle.trim()}
                className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> 添加章节
              </button>
            </form>
          </section>
        </div>

        {/* 右：媒体库 */}
        <div className="space-y-4">
          <MediaPanel onAssetsChange={setAssets} />
        </div>
      </div>
    </div>
  );
}
