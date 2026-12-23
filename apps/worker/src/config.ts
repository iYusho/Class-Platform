/**
 * Worker 运行时配置，全部来自环境变量（与根目录 .env.example 对齐）。
 */

export interface WorkerConfig {
  redisUrl: string;
  storageDriver: "s3" | "local";
  localStorageDir: string;
  s3: {
    endpoint: string;
    region: string;
    accessKey: string;
    secretKey: string;
    bucket: string;
    forcePathStyle: boolean;
  };
  concurrency: number;
  ffmpegBin: string;
  ffprobeBin: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const driver = (env.STORAGE_DRIVER ?? "s3").toLowerCase() === "local" ? "local" : "s3";

  return {
    redisUrl: env.REDIS_URL ?? "redis://localhost:6379",
    storageDriver: driver,
    localStorageDir: env.LOCAL_STORAGE_DIR ?? "./.local-storage",
    s3: {
      endpoint: requireEnvName(env, "S3_ENDPOINT", driver === "s3"),
      region: env.S3_REGION ?? "us-east-1",
      accessKey: requireEnvName(env, "S3_ACCESS_KEY", driver === "s3"),
      secretKey: requireEnvName(env, "S3_SECRET_KEY", driver === "s3"),
      bucket: requireEnvName(env, "S3_BUCKET", driver === "s3"),
      forcePathStyle: (env.S3_FORCE_PATH_STYLE ?? "true").toLowerCase() !== "false"
    },
    concurrency: intEnv("TRANSCODE_CONCURRENCY", 2),
    ffmpegBin: env.FFMPEG_BIN ?? "ffmpeg",
    ffprobeBin: env.FFPROBE_BIN ?? "ffprobe"
  };
}

function requireEnvName(env: NodeJS.ProcessEnv, name: string, required: boolean): string {
  const value = env[name];
  if (!value) {
    if (required) {
      throw new Error(`Missing required environment variable: ${name}`);
    }
    return "";
  }
  return value;
}
