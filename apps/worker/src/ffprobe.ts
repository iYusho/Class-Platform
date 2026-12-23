import { spawn } from "node:child_process";

export interface ProbeResult {
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  hasAudio: boolean;
}

interface FfprobeStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  duration?: string;
  disposition?: { attached_pic?: number };
}

interface FfprobeOutput {
  streams?: FfprobeStream[];
  format?: { duration?: string };
}

/**
 * 使用 ffprobe 探测源视频元数据。
 * 无音轨视频是合法输入（hasAudio=false），不视为错误。
 */
export async function probeVideo(
  filePath: string,
  ffprobeBin = "ffprobe"
): Promise<ProbeResult> {
  const raw = await runFfprobe(filePath, ffprobeBin);
  const parsed = JSON.parse(raw) as FfprobeOutput;

  const videoStream = (parsed.streams ?? []).find(
    (stream) =>
      stream.codec_type === "video" && stream.disposition?.attached_pic !== 1
  );
  if (!videoStream || !videoStream.width || !videoStream.height) {
    throw new Error(`No video stream found in ${filePath}`);
  }

  const hasAudio = (parsed.streams ?? []).some((stream) => stream.codec_type === "audio");

  const durationSec =
    parseDuration(parsed.format?.duration) ??
    parseDuration(videoStream.duration) ??
    0;

  return {
    width: videoStream.width,
    height: videoStream.height,
    durationSec,
    fps: parseFrameRate(videoStream.avg_frame_rate) ?? parseFrameRate(videoStream.r_frame_rate) ?? 30,
    hasAudio
  };
}

/** 将 ffmpeg stderr 的 time= 进度行解析为秒数的逻辑见 hls.ts（parseFfmpegTimeProgress）。 */

function runFfprobe(filePath: string, ffprobeBin: string): Promise<string> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(ffprobeBin, [
      "-v",
      "error",
      "-print_format",
      "json",
      "-show_streams",
      "-show_format",
      filePath
    ]);
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      rejectPromise(new Error(`Failed to spawn ${ffprobeBin}: ${error.message}`));
    });
    child.on("close", (code) => {
      if (code !== 0) {
        rejectPromise(
          new Error(`ffprobe exited with code ${code}: ${stderr.slice(0, 2000)}`)
        );
        return;
      }
      resolvePromise(stdout);
    });
  });
}

function parseDuration(value?: string): number | null {
  if (!value) return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** 解析 "30000/1001" 形式的帧率；无效或 0/0 返回 null。 */
export function parseFrameRate(value?: string): number | null {
  if (!value) return null;
  const [num, den] = value.split("/");
  const numerator = Number.parseFloat(num);
  const denominator = den === undefined ? 1 : Number.parseFloat(den);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return null;
  }
  const fps = numerator / denominator;
  return fps > 0 ? fps : null;
}
