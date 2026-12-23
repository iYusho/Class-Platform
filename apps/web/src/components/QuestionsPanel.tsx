"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, CornerDownRight, Loader2, MessageSquarePlus, PlusCircle, Send } from "lucide-react";
import { apiGet, apiPatch, apiPost, ApiError } from "@/lib/api";
import { formatDuration, formatRelativeTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import Avatar from "@/components/Avatar";
import { EmptyState, Notice } from "@/components/ui";
import type { QuestionBrief } from "@/lib/types";

interface QuestionsPanelProps {
  lessonId: string;
  /** 提问需要已选课 */
  canAsk: boolean;
  /** 当前用户是否可采纳答案（讲师/ADMIN） */
  isModerator: boolean;
  /** 获取当前播放秒数 */
  getCurrentTime: () => number;
  /** 点击问题时间戳跳转播放 */
  onSeekTo: (sec: number) => void;
}

/**
 * 课时问答：提问（可附带时间戳）、回复、采纳最佳答案。
 */
export default function QuestionsPanel({ lessonId, canAsk, isModerator, getCurrentTime, onSeekTo }: QuestionsPanelProps) {
  const { user } = useSession();
  const [questions, setQuestions] = useState<QuestionBrief[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [attachTimestamp, setAttachTimestamp] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

  async function load() {
    try {
      const res = await apiGet<{ items: QuestionBrief[] }>(`/api/lessons/${lessonId}/questions`);
      setQuestions(res.items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "问答加载失败");
      setQuestions([]);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId]);

  async function submitQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await apiPost(`/api/lessons/${lessonId}/questions`, {
        title: title.trim(),
        content: content.trim(),
        timestampSec: attachTimestamp ? Math.floor(getCurrentTime()) : undefined
      });
      setTitle("");
      setContent("");
      setAttachTimestamp(false);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "提问失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAnswer(questionId: string) {
    const draft = (replyDraft[questionId] ?? "").trim();
    if (!draft) return;
    setReplyingId(questionId);
    setError(null);
    try {
      await apiPost(`/api/questions/${questionId}/answers`, { content: draft });
      setReplyDraft((d) => ({ ...d, [questionId]: "" }));
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "回复失败");
    } finally {
      setReplyingId(null);
    }
  }

  async function acceptAnswer(questionId: string, answerId: string) {
    setError(null);
    try {
      await apiPatch(`/api/questions/${questionId}/answers/${answerId}/accept`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "采纳失败");
    }
  }

  function canAccept(question: QuestionBrief): boolean {
    if (!user) return false;
    return isModerator || user.id === question.user?.id;
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-700">
          共 {questions?.length ?? 0} 个问题
          <span className="ml-2 font-normal text-slate-400">向讲师和同学求助，通常 24 小时内会有解答</span>
        </h3>
        {canAsk && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
          >
            <MessageSquarePlus className="h-4 w-4" />
            {showForm ? "收起" : "我要提问"}
          </button>
        )}
      </div>

      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      {showForm && canAsk && (
        <form onSubmit={submitQuestion} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            placeholder="问题标题（如：第 3 分钟的梯度下降公式如何推导？）"
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            maxLength={10000}
            placeholder="补充你的问题描述…"
            className="mt-2 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
          <div className="mt-2 flex items-center justify-between">
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={attachTimestamp}
                onChange={(e) => setAttachTimestamp(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-slate-300 accent-blue-600"
              />
              附带当前视频时间戳
              <span className="font-mono text-blue-700">{formatDuration(getCurrentTime())}</span>
            </label>
            <button
              type="submit"
              disabled={submitting || !title.trim() || !content.trim()}
              className="flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              发布提问
            </button>
          </div>
        </form>
      )}

      {!canAsk && (
        <Notice tone="info" title="提问需要加入课程">
          加入课程后可以向讲师提问，并可附带视频时间戳精确定位疑问点。
        </Notice>
      )}

      {questions === null ? (
        <p className="py-8 text-center text-sm text-slate-400">加载中…</p>
      ) : questions.length === 0 ? (
        <EmptyState text="还没有提问，第一个提问的人往往收获最大" />
      ) : (
        <ul className="space-y-4">
          {questions.map((question) => (
            <li key={question.id} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center gap-2.5">
                <Avatar name={question.user?.name ?? "?"} avatarUrl={null} size="sm" />
                <span className="text-sm font-medium text-slate-800">{question.user?.name ?? "匿名"}</span>
                <span className="text-xs text-slate-400">{formatRelativeTime(question.createdAt)}</span>
                {question.isResolved && (
                  <span className="ml-auto flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> 已解决
                  </span>
                )}
              </div>
              <h4 className="mt-2 font-medium text-slate-900">{question.title}</h4>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{question.content}</p>
              {question.timestampSec !== null && question.timestampSec !== undefined && (
                <button
                  onClick={() => onSeekTo(question.timestampSec as number)}
                  className="mt-2 inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 font-mono text-xs text-blue-700 hover:bg-blue-100"
                >
                  📍 {formatDuration(question.timestampSec)}
                  <span className="font-sans">跳转视频</span>
                </button>
              )}

              {/* 回答列表 */}
              {question.answers.length > 0 && (
                <ul className="mt-3 space-y-2.5 border-t border-slate-100 pt-3">
                  {question.answers.map((answer) => (
                    <li
                      key={answer.id}
                      className={`rounded-lg p-3 ${answer.isAccepted ? "bg-emerald-50/70 ring-1 ring-emerald-200" : "bg-slate-50"}`}
                    >
                      <div className="flex items-center gap-2">
                        <Avatar name={answer.user?.name ?? "?"} avatarUrl={null} size="sm" />
                        <span className="text-xs font-medium text-slate-700">{answer.user?.name ?? "匿名"}</span>
                        {answer.isAccepted && (
                          <span className="flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> 最佳答案
                          </span>
                        )}
                        <span className="text-xs text-slate-400">{formatRelativeTime(answer.createdAt)}</span>
                        {canAccept(question) && !answer.isAccepted && (
                          <button
                            onClick={() => void acceptAnswer(question.id, answer.id)}
                            className="ml-auto text-xs text-emerald-700 hover:underline"
                          >
                            采纳
                          </button>
                        )}
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{answer.content}</p>
                    </li>
                  ))}
                </ul>
              )}

              {/* 回复入口 */}
              {user && (
                <div className="mt-3 flex items-start gap-2">
                  <CornerDownRight className="mt-2 h-4 w-4 shrink-0 text-slate-300" />
                  {replyDraft[question.id] !== undefined || replyingId === question.id ? (
                    <div className="flex-1">
                      <textarea
                        value={replyDraft[question.id] ?? ""}
                        onChange={(e) => setReplyDraft((d) => ({ ...d, [question.id]: e.target.value }))}
                        rows={2}
                        maxLength={10000}
                        placeholder="写下你的回答…"
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                      />
                      <div className="mt-1.5 flex justify-end gap-2">
                        <button
                          onClick={() => setReplyDraft((d) => ({ ...d, [question.id]: "" }))}
                          className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100"
                        >
                          取消
                        </button>
                        <button
                          onClick={() => void submitAnswer(question.id)}
                          disabled={replyingId === question.id || !(replyDraft[question.id] ?? "").trim()}
                          className="flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                        >
                          {replyingId === question.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlusCircle className="h-3 w-3" />}
                          回复
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setReplyDraft((d) => ({ ...d, [question.id]: "" }))}
                      className="text-xs text-slate-400 hover:text-blue-700"
                    >
                      回复这个问题
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
