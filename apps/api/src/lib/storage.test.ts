import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { AppError, parseWith } from "./errors.js";
import { createLocalStorageDriver, assertSafeStorageKey, sanitizeFilename } from "./storage.js";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

test("parseWith returns parsed data for valid input", () => {
  const schema = z.object({ page: z.coerce.number().int().min(1).default(1), q: z.string().optional() });
  const result = parseWith(schema, { page: "3", q: " react " });
  assert.equal(result.page, 3);
  assert.equal(result.q, " react ");
});

test("parseWith throws a unified VALIDATION_ERROR with issue details", () => {
  const schema = z.object({ pageSize: z.coerce.number().int().min(1).max(50) });
  try {
    parseWith(schema, { pageSize: "5000" });
    assert.fail("expected AppError");
  } catch (error) {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 422);
    assert.equal(error.code, "VALIDATION_ERROR");
    const issues = (error.details as { issues: Array<{ path: string; message: string }> }).issues;
    assert.ok(Array.isArray(issues) && issues.length > 0);
    assert.equal(issues[0].path, "pageSize");
  }
});

test("parseWith rejects missing required fields", () => {
  const schema = z.object({ role: z.enum(["STUDENT", "INSTRUCTOR", "ADMIN"]) });
  assert.throws(() => parseWith(schema, {}), AppError);
  assert.throws(() => parseWith(schema, { role: "SUPERUSER" }), AppError);
});

test("assertSafeStorageKey blocks path traversal", () => {
  assert.doesNotThrow(() => assertSafeStorageKey("hls/asset-1/master.m3u8"));
  assert.doesNotThrow(() => assertSafeStorageKey("raw/asset-1/source.mp4"));
  assert.throws(() => assertSafeStorageKey("../etc/passwd"));
  assert.throws(() => assertSafeStorageKey("hls/../../etc/passwd"));
  assert.throws(() => assertSafeStorageKey("/absolute/key"));
  assert.throws(() => assertSafeStorageKey("back\\slash"));
  assert.throws(() => assertSafeStorageKey(""));
});

test("sanitizeFilename strips unsafe characters", () => {
  assert.equal(sanitizeFilename("lecture 01.mp4"), "lecture_01.mp4");
  assert.equal(sanitizeFilename("../../evil.mp4"), "evil.mp4");
  assert.equal(sanitizeFilename("视频-01.mp4"), "_-01.mp4");
  assert.equal(sanitizeFilename(""), "source.mp4");
});

test("local storage driver reads and writes files under the root dir", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cp-storage-test-"));
  const driver = createLocalStorageDriver(root);
  await driver.ensureReady();

  const sourcePath = path.join(root, "tmp-source.bin");
  await writeFile(sourcePath, Buffer.from("hello storage"));
  await driver.writeObjectFromFile("raw/asset-1/source.mp4", sourcePath);

  const buffer = await driver.readObject("raw/asset-1/source.mp4");
  assert.equal(buffer.toString("utf8"), "hello storage");
  assert.equal(driver.kind, "local");

  await assert.rejects(() => driver.readObject("../outside.txt"));
  await assert.rejects(() => driver.readObject(`raw/missing-${randomUUID()}.bin`));
});
