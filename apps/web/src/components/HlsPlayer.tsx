"use client";

import Hls from "hls.js";
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from "react";
import { AlertTriangle, Gauge, MonitorPlay, RotateCcw } from "lucide-react";
import { formatDuration } from "@/lib/format";
import {
  PREFERRED_QUALITY_STORAGE_KEY,
  PREFERRED_RATE_STORAGE_KEY,
  pickPreferredLevelIndex,
  PLAYBACK_RATES,
  qualityLabelForHeight,
  sanitizePlaybackRate,
  sortQualityLabels
} from "@/lib/hls";

export interface HlsPlayerHandle {
  /** 跳转到指定秒数（笔记时间戳、课堂问答联动） */
  seekTo: (sec: number) => void;
  /** 当前播放位置（秒） */
  getCurrentTime: () => number;
  /** 当前时长（秒） */
  getDuration: () => number;
  play: () => void;
  pause: () => void;
}

interface HlsPlayerProps {
  /** 已签名的 master.m3u8 代理地址 */
  src: string;
  /** 断点续播位置（秒） */
  lastPositionSec?: number;
  onProgress?: (positionSec: number, durationSec: number) => void;
  onEnded?: () => void;
  onError?: (message: string) => void;
  className?: string;
}

interface QualityLevel {
  index: number;
  label: string;
  height: number;
}

const PROGRESS_REPORT_INTERVAL_SEC = 10;

/**
 * HLS 自适应播放器：
 * - 支持 hls.js 的浏览器走 MSE + ABR；Safari 走原生 `application/vnd.apple.mpegurl`；
 * - 清晰度切换（自动 ABR + 手动档位，偏好写入 localStorage）；
 * - 倍速切换（0.5x ~ 2.0x）；
 * - 快捷键：空格播放/暂停、←/→ 快退/快进 5s、F 全屏；
 * - 加载完成自动 seek 断点续播，每 10s 节流上报进度，暂停/播完立即上报。
 */
const HlsPlayer = forwardRef<HlsPlayerHandle, HlsPlayerProps>(function HlsPlayer(
  { src, lastPositionSec = 0, onProgress, onEnded, onError, className = "" },
  ref
) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastReportRef = useRef(0);

  const [levels, setLevels] = useState<QualityLevel[]>([]);
  const [activeQuality, setActiveQuality] = useState<string>("auto");
  const [activeRate, setActiveRate] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [seekFeedback, setSeekFeedback] = useState<{ dir: -1 | 1; at: number } | null>(null);

  // ---- 外部命令式接口 ----
  useImperativeHandle(
    ref,
    (): HlsPlayerHandle => ({
      seekTo: (sec) => {
        const video = videoRef.current;
        if (!video) return;
        video.currentTime = Math.max(0, Math.min(sec, video.duration || sec));
        void video.play().catch(() => undefined);
      },
      getCurrentTime: () => videoRef.current?.currentTime ?? 0,
      getDuration: () => videoRef.current?.duration ?? 0,
      play: () => void videoRef.current?.play().catch(() => undefined),
      pause: () => videoRef.current?.pause()
    }),
    []
  );

  // ---- 立即上报（暂停/播完/手动）----
  const reportNow = useCallback(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.currentTime)) return;
    lastReportRef.current = video.currentTime;
    onProgress?.(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
  }, [onProgress]);

  // ---- 节流上报（播放中）----
  const reportThrottled = useCallback(() => {
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.currentTime)) return;
    if (Math.abs(video.currentTime - lastReportRef.current) < PROGRESS_REPORT_INTERVAL_SEC) return;
    lastReportRef.current = video.currentTime;
    onProgress?.(video.currentTime, Number.isFinite(video.duration) ? video.duration : 0);
  }, [onProgress]);

  // ---- 播放器初始化（hls.js / 原生兜底）----
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    setError(null);
    setLevels([]);
    setActiveQuality("auto");

    let destroyed = false;

    function applyPreferredQuality(available: QualityLevel[]) {
      let preferred: string | null = null;
      try {
        preferred = window.localStorage.getItem(PREFERRED_QUALITY_STORAGE_KEY);
      } catch {
        preferred = null;
      }
      if (!preferred || preferred === "auto") return;
      const idx = pickPreferredLevelIndex(
        available.map((l) => ({ height: l.height })),
        preferred
      );
      if (idx >= 0 && hlsRef.current) {
        hlsRef.current.currentLevel = idx;
        setActiveQuality(preferred);
      }
    }

    if (Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        // ABR 开启（默认策略：根据带宽与缓冲自适应）
        abrEwmaDefaultEstimate: 1_000_000,
        maxBufferLength: 30
      });
      hlsRef.current = hls;
      hls.attachMedia(video);
      hls.loadSource(src);

      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (destroyed) return;
        const parsed: QualityLevel[] = data.levels
          .map((level, index) => ({
            index,
            height: level.height ?? 0,
            label: level.height ? qualityLabelForHeight(level.height) : `档位 ${index + 1}`
          }))
          .sort((a, b) => b.height - a.height);
        setLevels(parsed);
        applyPreferredQuality(parsed);
        void video.play().catch(() => undefined);
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        if (hls.autoLevelEnabled) {
          const level = hls.levels[data.level];
          if (level?.height) setActiveQuality("auto");
        }
      });

      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (!data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
          return;
        }
        const message =
          data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR
            ? "无法加载视频清单，播放地址可能已过期，请刷新重试"
            : "视频播放出错，请刷新页面重试";
        setError(message);
        onError?.(message);
      });
    } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
      // Safari / iOS 原生 HLS 兜底
      video.src = src;
      void video.play().catch(() => undefined);
    } else {
      const message = "当前浏览器不支持 HLS 播放，请使用最新版 Chrome / Edge / Safari";
      setError(message);
      onError?.(message);
    }

    return () => {
      destroyed = true;
      hlsRef.current?.destroy();
      hlsRef.current = null;
      video.removeAttribute("src");
      video.load();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  // ---- 断点续播 / 倍速恢复 / 媒体事件 ----
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    let resumeApplied = false;

    const onLoadedMetadata = () => {
      setDuration(Number.isFinite(video.duration) ? video.duration : 0);
      if (!resumeApplied && lastPositionSec > 0 && Number.isFinite(video.duration)) {
        resumeApplied = true;
        // 接近结尾则从头重播
        if (video.duration - lastPositionSec > 10 && lastPositionSec < video.duration) {
          video.currentTime = lastPositionSec;
        }
      }
      let savedRate: number | null = null;
      try {
        savedRate = sanitizePlaybackRate(window.localStorage.getItem(PREFERRED_RATE_STORAGE_KEY));
      } catch {
        savedRate = null;
      }
      if (savedRate) {
        video.playbackRate = savedRate;
        setActiveRate(savedRate);
      }
    };
    const onTimeUpdate = () => {
      setCurrentTime(video.currentTime);
      if (!video.paused) reportThrottled();
    };
    const onPause = () => reportNow();
    const onEnded = () => {
      reportNow();
      onEnded?.();
    };
    const onDurationChange = () => setDuration(Number.isFinite(video.duration) ? video.duration : 0);

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("durationchange", onDurationChange);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("pause", onPause);
    video.addEventListener("ended", onEnded);
    return () => {
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("durationchange", onDurationChange);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("ended", onEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportNow, reportThrottled]);

  // ---- 快捷键 ----
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)
      ) {
        return;
      }
      const video = videoRef.current;
      if (!video) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (video.paused) void video.play().catch(() => undefined);
        else video.pause();
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        video.currentTime = Math.max(0, video.currentTime - 5);
        setSeekFeedback({ dir: -1, at: Date.now() });
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 5);
        setSeekFeedback({ dir: 1, at: Date.now() });
      } else if (e.code === "KeyF") {
        e.preventDefault();
        if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
        else void wrapperRef.current?.requestFullscreen().catch(() => undefined);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!seekFeedback) return;
    const t = window.setTimeout(() => setSeekFeedback(null), 600);
    return () => window.clearTimeout(t);
  }, [seekFeedback]);

  // ---- 清晰度 / 倍速切换 ----
  const selectQuality = useCallback((label: string) => {
    try {
      window.localStorage.setItem(PREFERRED_QUALITY_STORAGE_KEY, label);
    } catch {
      // localStorage 不可用时忽略
    }
    setActiveQuality(label);
    const hls = hlsRef.current;
    if (!hls) return;
    if (label === "auto") {
      // 恢复 ABR 自动
      hls.currentLevel = -1;
      hls.nextLevel = -1;
      hls.autoLevelCapping = -1;
    } else {
      const idx = pickPreferredLevelIndex(hls.levels, label);
      if (idx >= 0) hls.currentLevel = idx;
    }
  }, []);

  const selectRate = useCallback((rate: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.playbackRate = rate;
    setActiveRate(rate);
    try {
      window.localStorage.setItem(PREFERRED_RATE_STORAGE_KEY, String(rate));
    } catch {
      // ignore
    }
  }, []);

  const sortedLevelLabels = sortQualityLabels(levels.map((l) => l.label));
  const availableQualities = ["auto", ...sortedLevelLabels];
  const levelByLabel = new Map(levels.map((l) => [l.label, l]));

  return (
    <div ref={wrapperRef} className={`relative overflow-hidden bg-slate-950 ${className}`}>
      <video
        ref={videoRef}
        controls
        playsInline
        preload="metadata"
        className="aspect-video w-full"
        onSeeked={reportThrottled}
      />

      {/* 控制浮层：清晰度 / 倍速 */}
      <div className="pointer-events-none absolute right-3 top-3 z-10 flex items-center gap-2">
        <div className="pointer-events-auto group relative">
          <button
            className="flex items-center gap-1 rounded-lg bg-black/55 px-2.5 py-1.5 text-xs text-white backdrop-blur hover:bg-black/75"
            title="清晰度（偏好会记忆）"
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            {activeQuality === "auto"
              ? levels.length > 0
                ? `自动${levelByLabel.get(sortedLevelLabels[0]) ? ` · ${sortedLevelLabels[0]}` : ""}`
                : "清晰度"
              : activeQuality}
          </button>
          <div className="invisible absolute right-0 top-full z-20 mt-1 w-28 rounded-lg bg-slate-900/95 py-1 text-sm text-white opacity-0 shadow-xl backdrop-blur transition group-hover:visible group-hover:opacity-100">
            {availableQualities.map((label) => (
              <button
                key={label}
                onClick={() => selectQuality(label)}
                className={`flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-white/10 ${
                  activeQuality === label ? "text-blue-400" : ""
                }`}
              >
                {label === "auto" ? "自动（ABR）" : label}
                {label !== "auto" && levelByLabel.get(label) && (
                  <span className="text-[10px] text-slate-400">{levelByLabel.get(label)!.height}p</span>
                )}
              </button>
            ))}
          </div>
        </div>

        <div className="pointer-events-auto group relative">
          <button
            className="flex items-center gap-1 rounded-lg bg-black/55 px-2.5 py-1.5 text-xs text-white backdrop-blur hover:bg-black/75"
            title="播放倍速（偏好会记忆）"
          >
            <Gauge className="h-3.5 w-3.5" />
            {activeRate}x
          </button>
          <div className="invisible absolute right-0 top-full z-20 mt-1 w-20 rounded-lg bg-slate-900/95 py-1 text-sm text-white opacity-0 shadow-xl backdrop-blur transition group-hover:visible group-hover:opacity-100">
            {PLAYBACK_RATES.map((rate) => (
              <button
                key={rate}
                onClick={() => selectRate(rate)}
                className={`block w-full px-3 py-1.5 text-left text-xs hover:bg-white/10 ${
                  activeRate === rate ? "text-blue-400" : ""
                }`}
              >
                {rate}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 快进/快退反馈 & 快捷键提示 */}
      {seekFeedback && (
        <div
          key={seekFeedback.at}
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/60 px-4 py-2 text-sm text-white"
        >
          {seekFeedback.dir === -1 ? "« 快退 5s" : "快进 5s »"}
        </div>
      )}
      <div className="pointer-events-none absolute bottom-14 left-3 z-10 rounded bg-black/40 px-2 py-1 text-[10px] text-white/70">
        空格 播放/暂停 · ←/→ ±5s · F 全屏
      </div>

      {error && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-slate-950/85 text-center">
          <AlertTriangle className="h-8 w-8 text-amber-400" />
          <p className="max-w-sm px-4 text-sm text-slate-200">{error}</p>
          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <RotateCcw className="h-4 w-4" />
            刷新重试
          </button>
        </div>
      )}

      {/* 无障碍时长标注 */}
      <span className="sr-only">
        视频总时长 {formatDuration(duration)}，当前播放到 {formatDuration(currentTime)}
      </span>
    </div>
  );
});

export default HlsPlayer;
