import { writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { ProbeResult } from "./ffprobe.js";
import {
  buildFfmpegArgs,
  buildMasterPlaylist,
  resolveRenditionWidths,
  runFfmpeg,
  selectRenditions,
  type PlannedRendition
} from "./hls.js";
import { contentTypeForExt, type HlsArtifactFile } from "./storage.js";

export interface TranscodeOutput {
  /** master.m3u8 本地绝对路径 */
  masterPlaylistPath: string;
  /** 远端存储中的 master key：hls/<mediaAssetId>/master.m3u8 */
  masterKey: string;
  plannedRenditions: PlannedRendition[];
  /** 待上传的所有 HLS 产物（master + 各档位 index.m3u8 + .ts 分片） */
  artifacts: HlsArtifactFile[];
}

export interface RenditionProgressEvent {
  renditionIndex: number;
  renditionName: string;
  encodedSeconds: number;
}

/**
 * 完整转码流水线（不涉及 DB / 存储）：
 * 动态选档 -> 逐档位 ffmpeg（2s GOP 对齐、无音轨降级）-> 生成 master.m3u8 -> 汇总待上传产物。
 */
export async function transcodeToHls(options: {
  sourcePath: string;
  workDir: string;
  mediaAssetId: string;
  probe: ProbeResult;
  ffmpegBin?: string;
  onRenditionProgress?: (event: RenditionProgressEvent) => void;
  onRenditionCompleted?: (renditionIndex: number, renditionName: string) => void;
}): Promise<TranscodeOutput> {
  const {
    sourcePath,
    workDir,
    mediaAssetId,
    probe,
    ffmpegBin = "ffmpeg",
    onRenditionProgress,
    onRenditionCompleted
  } = options;

  const renditions = selectRenditions(probe.height);
  const plannedRenditions = resolveRenditionWidths(probe.width, probe.height, renditions);
  const artifacts: HlsArtifactFile[] = [];

  for (let index = 0; index < plannedRenditions.length; index += 1) {
    const rendition = plannedRenditions[index];
    const playlistPath = join(workDir, rendition.name, "index.m3u8");
    const args = buildFfmpegArgs({
      sourcePath,
      outDir: workDir,
      rendition,
      fps: probe.fps,
      hasAudio: probe.hasAudio
    });

    const result = await runFfmpeg({
      ffmpegBin,
      args,
      playlistPath,
      onEncodedSeconds: (encodedSeconds) => {
        onRenditionProgress?.({
          renditionIndex: index,
          renditionName: rendition.name,
          encodedSeconds
        });
      }
    });
    onRenditionCompleted?.(index, rendition.name);

    artifacts.push({
      absolutePath: result.playlistPath,
      key: `hls/${mediaAssetId}/${rendition.name}/index.m3u8`,
      contentType: contentTypeForExt(result.playlistPath)
    });
    for (const segmentPath of result.segmentPaths) {
      const fileName = basename(segmentPath);
      artifacts.push({
        absolutePath: segmentPath,
        key: `hls/${mediaAssetId}/${rendition.name}/${fileName}`,
        contentType: contentTypeForExt(segmentPath)
      });
    }
  }

  const masterPlaylistPath = join(workDir, "master.m3u8");
  await writeFile(masterPlaylistPath, buildMasterPlaylist(plannedRenditions, { hasAudio: probe.hasAudio }), "utf8");
  const masterKey = `hls/${mediaAssetId}/master.m3u8`;
  artifacts.push({
    absolutePath: masterPlaylistPath,
    key: masterKey,
    contentType: contentTypeForExt(masterPlaylistPath)
  });

  return { masterPlaylistPath, masterKey, plannedRenditions, artifacts };
}

/**
 * 计算整体进度百分比：档位序号 + 当前档位已编码时长 占 总档位数。
 * 完成上传前最高给到 99，100 留给任务 READY。
 */
export function computeOverallProgressPct(options: {
  renditionIndex: number;
  encodedSeconds: number;
  durationSec: number;
  totalRenditions: number;
}): number {
  const { renditionIndex, encodedSeconds, durationSec, totalRenditions } = options;
  if (totalRenditions <= 0) return 0;
  const renditionFraction =
    durationSec > 0 ? Math.min(1, Math.max(0, encodedSeconds / durationSec)) : 0;
  const overall = ((renditionIndex + renditionFraction) / totalRenditions) * 99;
  return Math.min(99, Math.max(0, Math.round(overall)));
}
