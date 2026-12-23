import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { Worker, type Job } from "bullmq";
import { Redis as IORedis } from "ioredis";
import { prisma, MediaStatus, TranscodeJobStatus } from "@class-platform/db";
import {
  HLS_JOB_NAME,
  HLS_QUEUE_NAME,
  type HlsTranscodeJobPayload
} from "@class-platform/shared";
import { loadConfig, type WorkerConfig } from "./config.js";
import { probeVideo } from "./ffprobe.js";
import { selectRenditions } from "./hls.js";
import { createStorageAdapter, type StorageAdapter } from "./storage.js";
import { computeOverallProgressPct, transcodeToHls } from "./transcode.js";

const ERROR_MESSAGE_MAX_LENGTH = 2000;
const PROGRESS_WRITE_STEP_PCT = 2;

/**
 * 处理单个 hls-transcode 任务：
 * 下载原始视频 -> ffprobe 探测 -> 动态选档 ffmpeg 转码（实时回写进度）-> 上传 HLS 产物 -> 更新 DB 状态。
 * 临时目录在 finally 中确保清理；失败时写入 FAILED 状态并抛出，交由 BullMQ 记录。
 */
export async function processTranscodeJob(
  job: Job<HlsTranscodeJobPayload>,
  config: WorkerConfig,
  storage: StorageAdapter
): Promise<void> {
  if (job.name !== HLS_JOB_NAME) {
    throw new Error(`Unexpected job name on queue ${HLS_QUEUE_NAME}: ${job.name}`);
  }
  validatePayload(job.data);

  const { mediaAssetId, transcodeJobId, rawStorageKey } = job.data;

  await prisma.transcodeJob.update({
    where: { id: transcodeJobId },
    data: {
      status: TranscodeJobStatus.PROCESSING,
      startedAt: new Date(),
      progressPct: 0,
      errorMessage: null
    }
  });
  await prisma.mediaAsset.update({
    where: { id: mediaAssetId },
    data: { status: MediaStatus.PROCESSING }
  });

  const workDir = await mkdtemp(join(tmpdir(), "hls-worker-"));
  try {
    const sourcePath = join(workDir, `source${extname(rawStorageKey) || ".mp4"}`);
    await storage.downloadRaw(rawStorageKey, sourcePath);

    const probe = await probeVideo(sourcePath, config.ffprobeBin);
    const totalRenditions = selectRenditions(probe.height).length;

    let lastWrittenPct = 0;
    const reportProgress = (pct: number): void => {
      const bounded = Math.min(99, Math.max(0, Math.round(pct)));
      if (bounded - lastWrittenPct < PROGRESS_WRITE_STEP_PCT) return;
      lastWrittenPct = bounded;
      void prisma.transcodeJob
        .update({
          where: { id: transcodeJobId },
          data: { progressPct: bounded }
        })
        .catch((error: unknown) => {
          console.error(`[worker] Failed to persist progress ${bounded}%:`, error);
        });
    };

    const output = await transcodeToHls({
      sourcePath,
      workDir,
      mediaAssetId,
      probe,
      ffmpegBin: config.ffmpegBin,
      onRenditionProgress: (event) => {
        reportProgress(
          computeOverallProgressPct({
            renditionIndex: event.renditionIndex,
            encodedSeconds: event.encodedSeconds,
            durationSec: probe.durationSec,
            totalRenditions
          })
        );
      }
    });

    await storage.uploadHlsArtifacts(output.artifacts);

    await prisma.$transaction([
      prisma.mediaAsset.update({
        where: { id: mediaAssetId },
        data: {
          status: MediaStatus.READY,
          hlsMasterKey: output.masterKey,
          durationSec: Math.round(probe.durationSec),
          width: probe.width,
          height: probe.height,
          resolutions: output.plannedRenditions.map((rendition) => rendition.name)
        }
      }),
      prisma.transcodeJob.update({
        where: { id: transcodeJobId },
        data: {
          status: TranscodeJobStatus.READY,
          progressPct: 100,
          finishedAt: new Date(),
          errorMessage: null
        }
      })
    ]);
  } catch (error) {
    const errorMessage = truncateErrorMessage(error);
    console.error(`[worker] Transcode job ${transcodeJobId} failed:`, errorMessage);
    // 失败即落库 FAILED；若 BullMQ 重试，下次进入会重新置为 PROCESSING
    await prisma.transcodeJob
      .update({
        where: { id: transcodeJobId },
        data: {
          status: TranscodeJobStatus.FAILED,
          errorMessage,
          finishedAt: new Date()
        }
      })
      .catch(() => undefined);
    await prisma.mediaAsset
      .update({
        where: { id: mediaAssetId },
        data: { status: MediaStatus.FAILED }
      })
      .catch(() => undefined);
    throw error;
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

function validatePayload(payload: HlsTranscodeJobPayload): void {
  if (
    typeof payload?.mediaAssetId !== "string" ||
    typeof payload?.transcodeJobId !== "string" ||
    typeof payload?.rawStorageKey !== "string"
  ) {
    throw new Error(`Invalid ${HLS_JOB_NAME} payload: ${JSON.stringify(payload)}`);
  }
}

function truncateErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, ERROR_MESSAGE_MAX_LENGTH);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const storage = createStorageAdapter(config);
  const connection = new IORedis(config.redisUrl, { maxRetriesPerRequest: null });

  const worker = new Worker<HlsTranscodeJobPayload>(
    HLS_QUEUE_NAME,
    (job) => processTranscodeJob(job, config, storage),
    {
      connection,
      concurrency: config.concurrency
    }
  );

  worker.on("active", (job) => {
    console.log(`[worker] Job ${job.id} (${job.name}) started`);
  });
  worker.on("progress", (job, progress) => {
    console.log(`[worker] Job ${job.id} progress: ${String(progress)}%`);
  });
  worker.on("completed", (job) => {
    console.log(`[worker] Job ${job.id} completed`);
  });
  worker.on("failed", (job, error) => {
    console.error(`[worker] Job ${job?.id ?? "?"} failed: ${error.message}`);
  });
  worker.on("error", (error) => {
    console.error(`[worker] Worker error: ${error.message}`);
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[worker] Received ${signal}, closing worker gracefully...`);
    try {
      // 等待当前正在执行的转码任务收尾后再关闭
      await worker.close();
      await connection.quit();
      await prisma.$disconnect();
      console.log("[worker] Shutdown complete");
    } catch (error) {
      console.error("[worker] Error during shutdown:", error);
    } finally {
      process.exit(0);
    }
  };

  process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));

  console.log(
    `[worker] Listening queue "${HLS_QUEUE_NAME}" (driver=${config.storageDriver}, concurrency=${config.concurrency})`
  );
}

main().catch((error) => {
  console.error("[worker] Fatal startup error:", error);
  process.exit(1);
});
