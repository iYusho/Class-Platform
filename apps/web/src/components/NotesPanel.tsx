"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, NotebookPen, Trash2 } from "lucide-react";
import { apiDelete, apiGet, apiPost, ApiError } from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { EmptyState, Notice } from "@/components/ui";
import type { NoteBrief } from "@/lib/types";

interface NotesPanelProps {
  lessonId: string;
  canWrite: boolean;
  /** 获取当前播放秒数（一键抓取时间戳） */
  getCurrentTime: () => number;
  /** 点击时间戳跳转播放 */
  onSeekTo: (sec: number) => void;
}

/**
 * 课堂笔记：抓取当前播放时间戳记录笔记，支持私有/公开，
 * 点击时间戳直接 seek 到对应位置。
 */
export default function NotesPanel({ lessonId, canWrite, getCurrentTime, onSeekTo }: NotesPanelProps) {
  const [notes, setNotes] = useState<NoteBrief[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [capturedAt, setCapturedAt] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function load() {
    try {
      const res = await apiGet<{ items: NoteBrief[] }>(`/api/lessons/${lessonId}/notes`, { scope: "all" });
      setNotes(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "笔记加载失败");
      setNotes([]);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  function captureTimestamp() {
    setCapturedAt(Math.floor(getCurrentTime()));
  }

  async function submitNote(e: React.FormEvent) {
    e.preventDefault();
    if (!content.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiPost(`/api/lessons/${lessonId}/notes`, {
        timestampSec: capturedAt ?? Math.floor(getCurrentTime()),
        content: content.trim(),
        isPublic
      });
      setContent("");
      setCapturedAt(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "笔记保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function removeNote(id: string) {
    try {
      await apiDelete(`/api/notes/${id}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "删除失败");
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[380px_1fr]">
      {canWrite && (
        <form onSubmit={submitNote} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">记笔记</span>
            <button
              type="button"
              onClick={captureTimestamp}
              className="flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700"
              title="抓取当前视频播放时间戳"
            >
              <NotebookPen className="h-3.5 w-3.5" />
              抓取时间戳
            </button>
          </div>
          <button
            type="button"
            onClick={() => capturedAt !== null && onSeekTo(capturedAt)}
            disabled={capturedAt === null}
            className={`mb-2 inline-flex rounded-md px-2 py-0.5 font-mono text-xs ${
              capturedAt !== null ? "bg-blue-100 text-blue-700 hover:bg-blue-200" : "bg-slate-200 text-slate-400"
            }`}
          >
            {capturedAt !== null ? formatDuration(capturedAt) : "--:--"}
            {capturedAt !== null && <span className="ml-1 font-sans">（点击试跳）</span>}
          </button>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            maxLength={10000}
            placeholder="记录知识点、疑问或心得…"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
          <div className="mt-2 flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <button
                type="button"
                role="switch"
                aria-checked={isPublic}
                onClick={() => setIsPublic((v) => !v)}
                className={`flex h-5 w-9 items-center rounded-full transition ${isPublic ? "bg-blue-600" : "bg-slate-300"}`}
              >
                <span
                  className={`mx-0.5 h-4 w-4 rounded-full bg-white transition ${isPublic ? "translate-x-4" : "translate-x-0"}`}
                />
              </button>
              {isPublic ? (
                <span className="flex items-center gap-1">
                  <Eye className="h-3.5 w-3.5 text-blue-600" /> 公开笔记
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <EyeOff className="h-3.5 w-3.5" /> 仅自己可见
                </span>
              )}
            </label>
            <button
              type="submit"
              disabled={submitting || !content.trim()}
              className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存笔记
            </button>
          </div>
        </form>
      )}
      {!canWrite && (
        <Notice tone="info" title="笔记功能需要选课">
          加入课程后即可记录课堂笔记，支持抓取视频时间戳快速定位。
        </Notice>
      )}

      <div>
        {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}
        {notes === null ? (
          <p className="py-8 text-center text-sm text-slate-400">加载中…</p>
        ) : notes.length === 0 ? (
          <EmptyState text="暂无笔记，学习时随手记下重点吧" />
        ) : (
          <ul className="space-y-2.5">
            {notes.map((note) => (
              <li key={note.id} className="group flex gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
                <button
                  onClick={() => onSeekTo(note.timestampSec)}
                  className="h-fit shrink-0 rounded-md bg-blue-50 px-2 py-1 font-mono text-xs font-medium text-blue-700 hover:bg-blue-100"
                  title="跳转到此时间点"
                >
                  {formatDuration(note.timestampSec)}
                </button>
                <div className="min-w-0 flex-1">
                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{note.content}</p>
                  <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-400">
                    <span>{note.user?.name ?? "我"}</span>
                    <span>{formatRelativeTime(note.createdAt)}</span>
                    {note.isPublic && (
                      <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] text-sky-700">公开</span>
                    )}
                    <button
                      onClick={() => void removeNote(note.id)}
                      className="ml-auto hidden items-center gap-0.5 text-rose-500 hover:underline group-hover:flex"
                    >
                      <Trash2 className="h-3 w-3" /> 删除
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
