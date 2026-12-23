import { createReadStream, createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import type { WorkerConfig } from "./config.js";

/** 上传到远端前缀 hls/<mediaAssetId>/ 下的单个产物文件。 */
export interface HlsArtifactFile {
  /** 本地临时目录中的绝对路径 */
  absolutePath: string;
  /** 远端/本地存储的目标 key，如 hls/<id>/master.m3u8 或 hls/<id>/720p/seg_0001.ts */
  key: string;
  contentType: string;
}

export interface StorageAdapter {
  /** 将原始视频下载到本地临时目录（local 驱动时是复制）。 */
  downloadRaw(rawStorageKey: string, destinationPath: string): Promise<void>;
  /** 并发上传所有 HLS 产物。 */
  uploadHlsArtifacts(files: HlsArtifactFile[]): Promise<void>;
}

export function contentTypeForExt(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".m3u8")) return "application/vnd.apple-mpegurl";
  if (lower.endsWith(".ts")) return "video/mp2t";
  if (lower.endsWith(".m4s")) return "video/iso.segment";
  if (lower.endsWith(".mp4")) return "video/mp4";
  return "application/octet-stream";
}

export function createStorageAdapter(config: WorkerConfig): StorageAdapter {
  return config.storageDriver === "local"
    ? new LocalStorageAdapter(config.localStorageDir)
    : new S3StorageAdapter(config);
}

/**
 * S3 / MinIO 存储适配器。
 * 下载：GetObject 流式写入临时文件；上传：PutObject（Content-Type 正确设置），并发执行。
 */
export class S3StorageAdapter implements StorageAdapter {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: WorkerConfig) {
    this.bucket = config.s3.bucket;
    this.client = new S3Client({
      region: config.s3.region,
      endpoint: config.s3.endpoint,
      forcePathStyle: config.s3.forcePathStyle,
      credentials: {
        accessKeyId: config.s3.accessKey,
        secretAccessKey: config.s3.secretKey
      }
    });
  }

  async downloadRaw(rawStorageKey: string, destinationPath: string): Promise<void> {
    await ensureParentDir(destinationPath);
    const response = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: rawStorageKey })
    );
    if (!response.Body) {
      throw new Error(`S3 object ${rawStorageKey} has empty body`);
    }
    await pipeline(response.Body as Readable, createWriteStream(destinationPath));
  }

  async uploadHlsArtifacts(files: HlsArtifactFile[]): Promise<void> {
    await Promise.all(
      files.map(async (file) => {
        await this.client.send(
          new PutObjectCommand({
            Bucket: this.bucket,
            Key: file.key,
            Body: createReadStream(file.absolutePath),
            ContentType: file.contentType
          })
        );
      })
    );
  }
}

/**
 * 本地文件系统存储适配器（STORAGE_DRIVER=local 回退）。
 * 目录布局与 S3 key 保持一致：<root>/<key>。
 */
export class LocalStorageAdapter implements StorageAdapter {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = resolve(rootDir);
  }

  private pathFor(key: string): string {
    const normalized = join(this.root, key);
    if (!normalized.startsWith(this.root)) {
      throw new Error(`Invalid storage key outside root: ${key}`);
    }
    return normalized;
  }

  async downloadRaw(rawStorageKey: string, destinationPath: string): Promise<void> {
    await ensureParentDir(destinationPath);
    await pipeline(createReadStream(this.pathFor(rawStorageKey)), createWriteStream(destinationPath));
  }

  async uploadHlsArtifacts(files: HlsArtifactFile[]): Promise<void> {
    // 本地驱动没有远端请求，逐个落盘；顺序执行避免深目录竞争
    for (const file of files) {
      const destination = this.pathFor(file.key);
      await ensureParentDir(destination);
      await pipeline(createReadStream(file.absolutePath), createWriteStream(destination));
    }
  }
}

async function ensureParentDir(filePath: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
}
