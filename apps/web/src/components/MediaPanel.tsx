"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CloudUpload, RotateCcw, Video } from "lucide-react";
import { DEFAULT_CHUNK_SIZE_BYTES } from "@class-platform/shared";
import { apiGet, apiPost, ApiError, buildApiUrl } from "@/lib/api";
import { formatDuration } from "@/lib/format";
import { MEDIA_STATUS_BADGE_CLASS, MEDIA_STATUS_LABELS, TRANSCODE_STATUS_LABELS } from "@/lib/labels";
import { Badge, Notice } from "@/components/ui";
import type { MediaAssetBrief, MediaStatusInfo } from "@/lib/types";

interface MediaPanelProps {
  /** 选中的媒体（用于绑定课时） */
  selectedMediaId?: string | null;
  onSelectMedia?: (mediaId: string) => void;
  /** 媒体列表变化时通知父组件（用于课时绑定媒体下拉） */
  onAssetsChange?: (items: MediaAssetBrief[]) => void;
}

const ACTIVE_STATUSES = new Set(["PENDING", "PROCESSING", "UPLOADING"]);
const POLL_INTERVAL_MS = 3000;

/**
 * 分片上传与转码监控面板：
 * - 大文件按 5MB 分片依次 PUT 上传，展示进度条；
 * - 转码期间每 3s 轮询状态（PENDING/PROCESSING/READY/FAILED）；
 * - 失败任务提供「重新转码」。
 */
export default function MediaPanel({ selectedMediaId, onSelectMedia, onAssetsChange }: MediaPanelProps) {
  const [assets, setAssets] = useState<MediaAssetBrief[] | null>(null);
  const [statusMap, setStatusMap] = useState<Record<string, MediaStatusInfo["transcodeJob"]>>({});
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<{ filename: string; pct: number; chunkIndex: number; totalChunks: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const loadAssets = useCallback(async () => {
    try {
      const res = await apiGet<{ items: MediaAssetBrief[] }>("/api/instructor/media");
      setAssets(res.items);
      onAssetsChange?.(res.items);
      return res.items;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "媒体列表加载失败");
      return [];
    }
  }, [onAssetsChange]);

  // 轮询活跃任务的转码状态
  const pollStatuses = useCallback(async () => {
    try {
      const res = await apiGet<{ items: MediaAssetBrief[] }>("/api/instructor/media");
      setAssets(res.items);
      onAssetsChange?.(res.items);
      const active = res.items.filter((a) => ACTIVE_STATUSES.has(a.status));
      if (active.length === 0) {
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        return;
      }
      const entries = await Promise.all(
        active.map(async (a) => {
          try {
            const info = await apiGet<MediaStatusInfo>(`/api/instructor/media/${a.id}/status`);
            return [a.id, info.transcodeJob] as const;
          } catch {
            return [a.id, null] as const;
          }
        })
      );
      setStatusMap((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    } catch {
      // 轮询失败静默重试
    }
  }, [onAssetsChange]);

  useEffect(() => {
    void loadAssets().then((items) => {
      if (items.some((a) => ACTIVE_STATUSES.has(a.status))) {
        if (timerRef.current === null) {
          timerRef.current = window.setInterval(() => void pollStatuses(), POLL_INTERVAL_MS);
        }
      }
    });
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
    };
  }, [loadAssets, pollStatuses]);

  function schedulePolling(items: MediaAssetBrief[]) {
    if (items.some((a) => ACTIVE_STATUSES.has(a.status)) && timerRef.current === null) {
      timerRef.current = window.setInterval(() => void pollStatuses(), POLL_INTERVAL_MS);
    }
  }

  async function handleFile(file: File) {
    setError(null);
    const totalChunks = Math.max(1, Math.ceil(file.size / DEFAULT_CHUNK_SIZE_BYTES));
    setUploading({ filename: file.name, pct: 0, chunkIndex: 0, totalChunks });
    try {
      const init = await apiPost<{ uploadId: string; chunkSize: number }>("/api/instructor/media/upload/init", {
        filename: file.name,
        mimeType: file.type || "video/mp4",
        fileSize: file.size,
        totalChunks
      });

      // 依次上传分片
      for (let index = 0; index < totalChunks; index++) {
        const start = index * init.chunkSize;
        const blob = file.slice(start, Math.min(start + init.chunkSize, file.size));
        await apiFetchPutChunk(init.uploadId, index, blob);
        setUploading((u) =>
          u ? { ...u, chunkIndex: index + 1, pct: Math.round(((index + 1) / totalChunks) * 100) } : u
        );
      }

      await apiPost(`/api/instructor/media/upload/${init.uploadId}/complete`);
      const items = await loadAssets();
      schedulePolling(items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "上传失败，请重试");
    } finally {
      setUploading(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function retryTranscode(mediaId: string) {
    setError(null);
    try {
      await apiPost(`/api/instructor/media/${mediaId}/retry`);
      schedulePolling([{ id: mediaId, status: "PENDING" } as MediaAssetBrief]);
      await loadAssets();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "重新转码失败");
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold text-slate-900">
        <Video className="h-5 w-5 text-blue-600" />
        媒体库 · 上传与转码
      </h2>
      <p className="mb-4 text-xs text-slate-400">
        大文件按 5MB 分片上传，完成后自动投递 HLS 多码率转码任务（1080p/720p/480p/360p）
      </p>

      {error && <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div>}

      <label
        className={`flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
          uploading ? "pointer-events-none opacity-60 border-slate-200" : "border-slate-300 hover:border-blue-400 hover:bg-blue-50/40"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          className="hidden"
          disabled={!!uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />
        <CloudUpload className="h-7 w-7 text-slate-400" />
        <span className="text-sm font-medium text-slate-700">
          {uploading ? "正在上传…" : "点击或拖拽选择视频文件（mp4 / mov）"}
        </span>
        <span className="text-xs text-slate-400">上传完成后自动开始 HLS 转码</span>
      </label>

      {uploading && (
        <div className="mt-3">
          <div className="mb-1 flex items-center justify-between text-xs text-slate-500">
            <span className="truncate">
              {uploading.filename} · 分片 {uploading.chunkIndex}/{uploading.totalChunks}
            </span>
            <span className="font-medium text-blue-700">{uploading.pct}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-200">
            <div className="h-full rounded-full bg-gradient-to-r from-blue-500 to-indigo-500 transition-all" style={{ width: `${uploading.pct}%` }} />
          </div>
        </div>
      )}

      {assets === null ? (
        <p className="py-6 text-center text-sm text-slate-400">加载中…</p>
      ) : assets.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-400">暂无媒体，先上传一个视频吧</p>
      ) : (
        <ul className="mt-4 divide-y divide-slate-100">
          {assets.map((asset) => {
            const job = statusMap[asset.id];
            const jobStatus = job?.status ?? (asset.status === "READY" ? "READY" : asset.status === "FAILED" ? "FAILED" : null);
            const isTranscoding = asset.status === "PENDING" || asset.status === "PROCESSING" || jobStatus === "PENDING" || jobStatus === "PROCESSING";
            return (
              <li
                key={asset.id}
                onClick={() => onSelectMedia?.(asset.id)}
                className={`flex cursor-pointer flex-col gap-2 py-3 transition sm:flex-row sm:items-center ${
                  selectedMediaId === asset.id ? "rounded-lg bg-blue-50/70 px-2 ring-1 ring-blue-200" : "hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 truncate text-sm font-medium text-slate-800">
                    {asset.status === "READY" && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
                    {asset.filename}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {(asset.fileSize / 1024 / 1024).toFixed(1)} MB
                    {asset.durationSec ? ` · 时长 ${formatDuration(asset.durationSec)}` : ""}
                  </p>
                  {isTranscoding && (
                    <div className="mt-1.5 flex max-w-xs items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-blue-500 transition-all"
                          style={{ width: `${job?.progressPct ?? (asset.status === "PENDING" ? 5 : 40)}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-400">{job?.progressPct ?? 0}%</span>
                    </div>
                  )}
                  {jobStatus === "FAILED" && job?.error && (
                    <p className="mt-1 text-xs text-rose-600">{job.error}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge className={MEDIA_STATUS_BADGE_CLASS[asset.status]}>
                    {jobStatus === "FAILED" && asset.status !== "FAILED"
                      ? TRANSCODE_STATUS_LABELS.FAILED
                      : MEDIA_STATUS_LABELS[asset.status]}
                  </Badge>
                  {(asset.status === "FAILED" || jobStatus === "FAILED") && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void retryTranscode(asset.id);
                      }}
                      className="flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-100"
                    >
                      <RotateCcw className="h-3 w-3" /> 重新转码
                    </button>
                  )}
                  {selectedMediaId === asset.id && <span className="text-xs font-medium text-blue-700">已选中</span>}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!assets?.length && !error && (
        <Notice tone="info" title="提示">
          上传前请确认视频编码格式为 H.264，转码 Worker 会输出 2s GOP 关键帧对齐的多码率 HLS。
        </Notice>
      )}
    </section>
  );
}

/** PUT 上传单个二进制分片 */
async function apiFetchPutChunk(uploadId: string, index: number, blob: Blob): Promise<void> {
  const res = await fetch(buildApiUrl(`/api/instructor/media/upload/${uploadId}/chunk/${index}`), {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: blob,
    credentials: "include"
  });
  if (!res.ok) {
    let message = `分片 ${index} 上传失败（${res.status}）`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json.error?.message) message = json.error.message;
    } catch {
      // keep default message
    }
    throw new ApiError("UPLOAD_CHUNK_FAILED", res.status, message);
  }
}
