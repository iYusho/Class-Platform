import { createReadStream, mkdirSync, readFileSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  type S3ClientConfig
} from "@aws-sdk/client-s3";
import type { ApiEnv } from "../env.js";

export interface StorageDriver {
  readonly kind: "s3" | "local";
  /** Read an object fully into memory (playlists and media chunks are small enough). */
  readObject(key: string): Promise<Buffer>;
  /** Upload an existing local file (used for merged raw uploads). */
  writeObjectFromFile(key: string, filePath: string): Promise<void>;
  /** Ensure the storage backend is usable (e.g. local root dir exists). */
  ensureReady(): Promise<void>;
}

/** Reject path traversal / absolute keys such as `../foo` or `/etc/passwd`. */
export function assertSafeStorageKey(key: string): void {
  if (!key || key.startsWith("/") || key.includes("\\") || key.split("/").includes("..")) {
    throw new Error(`Unsafe storage key: ${key}`);
  }
}

export function createLocalStorageDriver(rootDir: string): StorageDriver {
  const root = path.resolve(rootDir);
  return {
    kind: "local",
    async readObject(key) {
      assertSafeStorageKey(key);
      return readFileSync(path.join(root, key));
    },
    async writeObjectFromFile(key, filePath) {
      assertSafeStorageKey(key);
      const target = path.join(root, key);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(filePath, target);
    },
    async ensureReady() {
      await mkdir(root, { recursive: true });
    }
  };
}

export function createS3StorageDriver(env: ApiEnv["s3"]): StorageDriver {
  const config: S3ClientConfig = {
    region: env.region,
    credentials: { accessKeyId: env.accessKey, secretAccessKey: env.secretKey },
    forcePathStyle: env.forcePathStyle
  };
  if (env.endpoint) {
    config.endpoint = env.endpoint;
  }
  const client = new S3Client(config);
  const bucket = env.bucket;

  return {
    kind: "s3",
    async readObject(key) {
      assertSafeStorageKey(key);
      const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const body = result.Body;
      if (!body) throw new Error(`S3 object ${key} has empty body`);
      const bytes = await body.transformToByteArray();
      return Buffer.from(bytes);
    },
    async writeObjectFromFile(key, filePath) {
      assertSafeStorageKey(key);
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: createReadStream(filePath) })
      );
    },
    async ensureReady() {
      // Bucket creation is handled out of band (docker compose / deploy scripts).
    }
  };
}

export function createStorageFromEnv(env: ApiEnv): StorageDriver {
  return env.storageDriver === "s3"
    ? createS3StorageDriver(env.s3)
    : createLocalStorageDriver(env.localStorageDir);
}

/** Keep only safe filename characters; used for raw upload storage keys. */
export function sanitizeFilename(name: string): string {
  const base = path
    .basename(name)
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_{2,}/g, "_");
  return base.length > 0 ? base.slice(-180) : "source.mp4";
}
