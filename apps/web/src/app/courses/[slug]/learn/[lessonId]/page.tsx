"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  LogIn,
  NotebookPen,
  MessagesSquare,
  SkipForward,
  X
} from "lucide-react";
import HlsPlayer, { type HlsPlayerHandle } from "@/components/HlsPlayer";
import LessonSidebar from "@/components/LessonSidebar";
import NotesPanel from "@/components/NotesPanel";
import QuestionsPanel from "@/components/QuestionsPanel";
import { Loading, Notice } from "@/components/ui";
import { apiGet, apiPut, beaconPost, ApiError } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { LessonPlayInfo } from "@/lib/types";

type TabKey = "notes" | "questions";

/**
 * 在线课程播放页：
 * - HLS 自适应播放 + 断点续播 + 进度记忆（10s 节流 / 暂停立即 / sendBeacon 兜底）；
 * - 右侧选集连播（播完倒计时自动下一节）；
 * - 课堂笔记与课时问答互动。
 */
export default function LessonLearnPage() {
  const { slug, lessonId } = useParams<{ slug: string; lessonId: string }>();
  const router = useRouter();
  const { user } = useSession();

  const playerRef = useRef<HlsPlayerHandle | null>(null);
  const [playInfo, setPlayInfo] = useState<LessonPlayInfo | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("notes");

  // 连播倒计时
  const [countdown, setCountdown] = useState<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  // 最近一次待上报位置（切集/卸载时立即上报）
  const pendingPositionRef = useRef<{ positionSec: number; durationSec: number } | null>(null);
  const canTrackRef = useRef(false);

  const loadPlayInfo = useCallback(async () => {
    setError(null);
    setPlayInfo(null);
    setCountdown(null);
    try {
      const res = await apiGet<LessonPlayInfo>(`/api/lessons/${lessonId}/play-info`);
      setPlayInfo(res);
      canTrackRef.current = !!user; // 未登录（纯试看）不上报进度
    } catch (err) {
      if (err instanceof ApiError) {
        setError({ code: err.code, message: err.message });
      } else {
        setError({ code: "NETWORK_ERROR", message: "网络异常，请稍后重试" });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonId, user?.id]);

  useEffect(() => {
    void loadPlayInfo();
  }, [loadPlayInfo]);

  // ---- 进度上报（10s 节流由播放器内部控制，此处负责请求）----
  const handleProgress = useCallback(
    (positionSec: number, durationSec: number) => {
      pendingPositionRef.current = { positionSec: Math.floor(positionSec), durationSec: Math.floor(durationSec) };
      if (!canTrackRef.current) return;
      void apiPut(`/api/lessons/${lessonId}/progress`, {
        positionSec: Math.floor(positionSec),
        durationSec: Math.floor(durationSec) || undefined
      }).catch(() => undefined);
    },
    [lessonId]
  );

  // ---- 切集 / 卸载：立即上报 ----
  useEffect(() => {
    return () => {
      const pending = pendingPositionRef.current;
      if (pending && canTrackRef.current) {
        void apiPut(`/api/lessons/${lessonId}/progress`, {
          positionSec: pending.positionSec,
          durationSec: pending.durationSec || undefined
        }).catch(() => undefined);
      }
    };
  }, [lessonId]);

  // ---- pagehide / visibilitychange：sendBeacon 兜底 ----
  useEffect(() => {
    const sendBeaconProgress = () => {
      const pending = pendingPositionRef.current;
      if (!pending || !canTrackRef.current) return;
      const ok = beaconPost(`/api/lessons/${lessonId}/progress/beacon`, {
        positionSec: pending.positionSec,
        durationSec: pending.durationSec || undefined
      });
      if (!ok) {
        // sendBeacon 不可用时退化为 keepalive fetch
        void fetch(`/api/lessons/${lessonId}/progress`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ positionSec: pending.positionSec, durationSec: pending.durationSec || undefined }),
          credentials: "include",
          keepalive: true
        }).catch(() => undefined);
      }
    };
    const onPageHide = () => sendBeaconProgress();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") sendBeaconProgress();
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [lessonId]);

  // ---- 播完自动连播倒计时 ----
  const stopCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
  }, []);

  const goNextLesson = useCallback(
    (nextLessonId: string | null) => {
      if (!nextLessonId || !playInfo) return;
      stopCountdown();
      router.push(`/courses/${playInfo.course.slug}/learn/${nextLessonId}`);
    },
    [playInfo, router, stopCountdown]
  );

  const handleEnded = useCallback(() => {
    const nextLessonId = playInfo?.nextLessonId ?? null;
    if (!nextLessonId) return;
    setCountdown(5);
    countdownTimerRef.current = window.setInterval(() => {
      setCountdown((c) => {
        if (c === null) return null;
        if (c <= 1) {
          window.clearInterval(countdownTimerRef.current!);
          countdownTimerRef.current = null;
          goNextLesson(nextLessonId);
          return null;
        }
        return c - 1;
      });
    }, 1000);
  }, [playInfo, goNextLesson]);

  useEffect(() => () => stopCountdown(), [stopCountdown]);

  function seekTo(sec: number) {
    playerRef.current?.seekTo(sec);
    setActiveTab("notes");
  }

  if (error) {
    if (error.code === "UNAUTHORIZED") {
      return (
        <div className="mx-auto max-w-lg px-4 py-16">
          <Notice
            tone="warn"
            title="请先登录"
            action={
              <Link
                href={`/login?redirect=/courses/${slug}/learn/${lessonId}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white"
              >
                <LogIn className="h-4 w-4" /> 去登录
              </Link>
            }
          >
            登录后即可观看课程视频并同步学习进度。
          </Notice>
        </div>
      );
    }
    if (error.code === "FORBIDDEN") {
      return (
        <div className="mx-auto max-w-lg px-4 py-16">
          <Notice
            tone="info"
            title="该课时需要加入课程后观看"
            action={
              <Link
                href={`/courses/${slug}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white"
              >
                查看课程详情并加入
              </Link>
            }
          >
            你可以试看带「免费试看」标签的课时，加入课程后解锁全部内容。
          </Notice>
        </div>
      );
    }
    if (error.code === "MEDIA_NOT_READY") {
      return (
        <div className="mx-auto max-w-lg px-4 py-16">
          <Notice tone="warn" title="视频还在准备中">
            本课时绑定的媒体尚未完成转码（或正在排队），请稍后再来观看。转码完成后即可正常播放。
          </Notice>
        </div>
      );
    }
    return (
      <div className="mx-auto max-w-lg px-4 py-16">
        <Notice tone="error" title="无法加载课时">
          {error.message}
        </Notice>
      </div>
    );
  }

  if (!playInfo) return <Loading text="正在加载课时…" />;

  const { lesson, course } = playInfo;

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-5">
      {/* 顶部返回与标题 */}
      <div className="mb-3 flex items-center gap-3">
        <Link
          href={`/courses/${course.slug}`}
          className="flex items-center gap-1 text-sm text-slate-500 hover:text-blue-700"
        >
          <ArrowLeft className="h-4 w-4" />
          课程详情
        </Link>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-bold text-slate-900">{lesson.title}</h1>
          <p className="text-xs text-slate-400">{course.title}</p>
        </div>
        {playInfo.isCompleted && (
          <span className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> 本节已完成
          </span>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        {/* 左：播放器 + 互动 Tab */}
        <div className="flex min-w-0 flex-col gap-5">
          <div className="relative overflow-hidden rounded-2xl shadow-md">
            <HlsPlayer
              ref={playerRef}
              src={playInfo.masterPlaylistUrl}
              lastPositionSec={playInfo.lastPositionSec}
              onProgress={handleProgress}
              onEnded={handleEnded}
            />
            {/* 连播倒计时横幅 */}
            {countdown !== null && playInfo.nextLessonId && (
              <div className="absolute bottom-20 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-slate-900/90 px-4 py-2.5 text-sm text-white shadow-xl">
                <span>
                  本节播放完毕，<span className="font-mono font-bold text-blue-400">{countdown}s</span> 后自动进入下一节
                </span>
                <button
                  onClick={() => void goNextLesson(playInfo.nextLessonId)}
                  className="flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-medium hover:bg-blue-700"
                >
                  <SkipForward className="h-3.5 w-3.5" /> 立即跳转
                </button>
                <button onClick={stopCountdown} className="rounded-lg p-1 hover:bg-white/10" title="取消连播">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* 互动 Tab */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="mb-4 flex gap-1 border-b border-slate-100">
              <button
                onClick={() => setActiveTab("notes")}
                className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-sm font-medium transition ${
                  activeTab === "notes"
                    ? "border-b-2 border-blue-600 text-blue-700"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <NotebookPen className="h-4 w-4" />
                课堂笔记
              </button>
              <button
                onClick={() => setActiveTab("questions")}
                className={`flex items-center gap-1.5 rounded-t-lg px-4 py-2.5 text-sm font-medium transition ${
                  activeTab === "questions"
                    ? "border-b-2 border-blue-600 text-blue-700"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <MessagesSquare className="h-4 w-4" />
                课时问答
              </button>
            </div>

            {activeTab === "notes" ? (
              <NotesPanel
                lessonId={lessonId}
                canWrite={canTrackRef.current}
                getCurrentTime={() => Math.floor(playerRef.current?.getCurrentTime() ?? 0)}
                onSeekTo={seekTo}
              />
            ) : (
              <QuestionsPanel
                lessonId={lessonId}
                canAsk={canTrackRef.current}
                isModerator={user?.role === "INSTRUCTOR" || user?.role === "ADMIN"}
                getCurrentTime={() => Math.floor(playerRef.current?.getCurrentTime() ?? 0)}
                onSeekTo={seekTo}
              />
            )}
          </div>
        </div>

        {/* 右：选集目录 */}
        <LessonSidebar
          chapters={course.chapters}
          currentLessonId={lessonId}
          enrolled={canTrackRef.current}
          isPreview={!user}
        />
      </div>
    </div>
  );
}
