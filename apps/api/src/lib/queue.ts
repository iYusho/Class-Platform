import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { HLS_JOB_NAME, HLS_QUEUE_NAME, type HlsTranscodeJobPayload } from "@class-platform/shared";
import type { ApiEnv } from "../env.js";

let queueSingleton: Queue | null = null;
let connectionSingleton: Redis | null = null;

export function getHlsQueue(env: ApiEnv): Queue {
  if (!queueSingleton) {
    const connection = new Redis(env.redisUrl, {
      maxRetriesPerRequest: null,
      lazyConnect: true
    });
    connection.connect().catch(() => {
      // Connection errors surface on individual commands; callers degrade gracefully.
    });
    connectionSingleton = connection;
    queueSingleton = new Queue(HLS_QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 5000 },
        removeOnComplete: 200,
        removeOnFail: 500
      }
    });
  }
  return queueSingleton;
}

/**
 * Enqueue an HLS transcode job. Returns `false` (instead of throwing) when
 * Redis is unreachable, so uploads still succeed and can be retried later.
 */
export async function enqueueHlsTranscode(
  env: ApiEnv,
  payload: HlsTranscodeJobPayload
): Promise<boolean> {
  try {
    const queue = getHlsQueue(env);
    await queue.add(HLS_JOB_NAME, payload, { jobId: `transcode-${payload.transcodeJobId}` });
    return true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[api] failed to enqueue hls-transcode job: ${message}`);
    return false;
  }
}

export async function closeQueue(): Promise<void> {
  const queue = queueSingleton;
  queueSingleton = null;
  if (queue) {
    await queue.close().catch(() => undefined);
  }
  const connection = connectionSingleton;
  connectionSingleton = null;
  if (connection) {
    await connection.quit().catch(() => undefined);
  }
}
