import { spawn } from "node:child_process";
import { readdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { HLS_RENDITION_LADDER, type HlsRenditionSpec } from "@class-platform/shared";
import type { ProbeResult } from "./ffprobe.js";

/** 架构文档 §4：单条视频最多输出 3 个清晰度档位。 */
const MAX_RENDITION_COUNT = 3;
export const HLS_SEGMENT_DURATION_SECONDS = 2;

/** 已解析出目标宽度的档位（用于 master playlist 的 RESOLUTION）。 */
export interface PlannedRendition extends HlsRenditionSpec {
  width: number;
}

/**
 * 动态档位选择：严格禁止向上超分。
 * 依据源视频高度从 HLS_RENDITION_LADDER 中筛选 height <= sourceHeight 的档位；
 * 若源视频低于 360p（无任何档位满足），保留 360p 作为保底单档位。
 * 依据架构文档 §4：>=1080p 输出 1080p+720p+480p（最多保留最高的 3 个档位）。
 */
export function selectRenditions(sourceHeight: number): readonly HlsRenditionSpec[] {
  if (!Number.isFinite(sourceHeight) || sourceHeight <= 0) {
    throw new Error(`Invalid source height: ${sourceHeight}`);
  }
  const matched = HLS_RENDITION_LADDER.filter((rendition) => rendition.height <= sourceHeight);
  if (matched.length > 0) {
    return matched.slice(0, MAX_RENDITION_COUNT);
  }
  return [HLS_RENDITION_LADDER[HLS_RENDITION_LADDER.length - 1]];
}

/**
 * 按源视频宽高比解析各档位目标宽度（宽度取偶，满足 H.264 编码要求）。
 */
export function resolveRenditionWidths(
  sourceWidth: number,
  sourceHeight: number,
  renditions: readonly HlsRenditionSpec[]
): PlannedRendition[] {
  if (!Number.isFinite(sourceWidth) || sourceWidth <= 0) {
    throw new Error(`Invalid source width: ${sourceWidth}`);
  }
  return renditions.map((rendition) => ({
    ...rendition,
    width: evenCeil((sourceWidth * rendition.height) / sourceHeight)
  }));
}

/**
 * 构建单个档位的 ffmpeg 命令参数：
 * - 2s 关键帧对齐（-g / -keyint_min / -sc_threshold 0），保证 hls.js ABR 无缝切流；
 * - 有音轨：AAC 编码；无音轨：-an（不报错）；
 * - 输出 <renditionName>/index.m3u8 + seg_%04d.ts。
 */
export function buildFfmpegArgs(options: {
  sourcePath: string;
  outDir: string;
  rendition: PlannedRendition;
  fps: number;
  hasAudio: boolean;
}): string[] {
  const { sourcePath, outDir, rendition, fps, hasAudio } = options;
  const gopSize = Math.max(2, Math.round(fps * HLS_SEGMENT_DURATION_SECONDS));
  const playlistPath = join(outDir, rendition.name, "index.m3u8");
  const segmentPattern = join(outDir, rendition.name, "seg_%04d.ts");

  const args = [
    "-y",
    "-i",
    sourcePath,
    "-vf",
    `scale=-2:${rendition.height}`,
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-profile:v",
    "main",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    `${rendition.videoBitrateKbps}k`,
    "-maxrate",
    `${rendition.maxrateKbps}k`,
    "-bufsize",
    `${rendition.bufsizeKbps}k`,
    "-g",
    String(gopSize),
    "-keyint_min",
    String(gopSize),
    "-sc_threshold",
    "0"
  ];

  if (hasAudio) {
    args.push(
      "-c:a",
      "aac",
      "-b:a",
      `${rendition.audioBitrateKbps}k`,
      "-ar",
      "48000",
      "-ac",
      "2"
    );
  } else {
    args.push("-an");
  }

  args.push(
    "-hls_time",
    String(HLS_SEGMENT_DURATION_SECONDS),
    "-hls_playlist_type",
    "vod",
    "-hls_list_size",
    "0",
    "-hls_segment_filename",
    segmentPattern,
    "-f",
    "hls",
    playlistPath
  );

  return args;
}

/**
 * 生成标准 master.m3u8：每个档位一行 #EXT-X-STREAM-INF（BANDWIDTH / RESOLUTION）+ 相对路径。
 * hasAudio=false 时 BANDWIDTH 仅计入视频码率。
 */
export function buildMasterPlaylist(
  renditions: readonly PlannedRendition[],
  options: { hasAudio?: boolean } = {}
): string {
  const { hasAudio = true } = options;
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3"];
  for (const rendition of renditions) {
    const bandwidthKbps =
      rendition.videoBitrateKbps + (hasAudio ? (rendition.audioBitrateKbps ?? 0) : 0);
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${bandwidthKbps * 1000},RESOLUTION=${rendition.width}x${rendition.height}`
    );
    lines.push(`${rendition.name}/index.m3u8`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * 解析 ffmpeg stderr 输出中的 time=HH:MM:SS.ms 为已编码秒数；不可解析时返回 null。
 */
export function parseFfmpegTimeProgress(line: string): number | null {
  const match = /time=(\d+):(\d{2}):(\d{2})\.(\d+)/.exec(line);
  if (!match) return null;
  const hours = Number.parseInt(match[1], 10);
  const minutes = Number.parseInt(match[2], 10);
  const seconds = Number.parseInt(match[3], 10);
  const fraction = Number.parseInt(match[4], 10) / 10 ** match[4].length;
  return hours * 3600 + minutes * 60 + seconds + fraction;
}

export interface FfmpegRunResult {
  playlistPath: string;
  segmentPaths: string[];
}

/**
 * 执行单档位 ffmpeg 转码，通过 stderr time= 实时回调已编码秒数。
 */
export function runFfmpeg(options: {
  ffmpegBin: string;
  args: string[];
  playlistPath: string;
  onEncodedSeconds?: (encodedSeconds: number) => void;
}): Promise<FfmpegRunResult> {
  const { ffmpegBin, args, playlistPath, onEncodedSeconds } = options;
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(ffmpegBin, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      stderr += text;
      if (onEncodedSeconds) {
        for (const line of text.split(/\r?\n/)) {
          const seconds = parseFfmpegTimeProgress(line);
          if (seconds !== null) {
            onEncodedSeconds(seconds);
          }
        }
      }
    });
    child.on("error", (error) => {
      rejectPromise(new Error(`Failed to spawn ${ffmpegBin}: ${error.message}`));
    });
    child.on("close", (code) => {
      if (code !== 0) {
        rejectPromise(
          new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-2000)}`)
        );
        return;
      }
      void collectSegmentPaths(playlistPath).then(resolvePromise, rejectPromise);
    });
  });
}

async function collectSegmentPaths(playlistPath: string): Promise<FfmpegRunResult> {
  const dir = dirname(playlistPath);
  const entries = await readdir(dir);
  const segmentPaths = entries
    .filter((name) => name.endsWith(".ts"))
    .sort()
    .map((name) => join(dir, name));
  return { playlistPath, segmentPaths };
}

function evenCeil(value: number): number {
  const rounded = Math.round(value);
  return rounded % 2 === 0 ? rounded : rounded + 1;
}
