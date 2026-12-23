import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { access, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { after, describe, it } from "node:test";
import { probeVideo } from "../ffprobe.js";
import { transcodeToHls } from "../transcode.js";

const execFileAsync = promisify(execFile);

const FFMPEG_BIN = process.env.FFMPEG_BIN ?? "ffmpeg";

function isFfmpegAvailable(): boolean {
  const result = spawnSync(FFMPEG_BIN, ["-version"], { encoding: "utf8" });
  return !result.error && result.status === 0;
}

const ffmpegAvailable = isFfmpegAvailable();
const skipReason = `ffmpeg binary "${FFMPEG_BIN}" not available in this environment; real transcode smoke test skipped (pure logic unit tests still run).`;

async function generateTestVideo(options: {
  outputPath: string;
  withAudio: boolean;
}): Promise<void> {
  const { outputPath, withAudio } = options;
  const args = [
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x360:rate=30:duration=3",
    ...(withAudio
      ? ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=3"]
      : []),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-g",
    "60",
    ...(withAudio ? ["-c:a", "aac", "-shortest"] : ["-an"]),
    outputPath
  ];
  await execFileAsync(FFMPEG_BIN, args, { timeout: 60_000 });
}

async function assertFileExists(path: string): Promise<void> {
  await access(path);
}

describe("real ffmpeg transcode smoke", () => {
  const tempRoot: string[] = [];

  after(async () => {
    await Promise.all(
      tempRoot.map((dir) => rm(dir, { recursive: true, force: true }))
    );
  });

  it("probes and transcodes a real video with audio into valid HLS", { skip: !ffmpegAvailable && skipReason }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "hls-smoke-audio-"));
    tempRoot.push(workDir);
    const sourcePath = join(workDir, "source.mp4");
    await generateTestVideo({ outputPath: sourcePath, withAudio: true });

    const probe = await probeVideo(sourcePath, FFMPEG_BIN);
    assert.equal(probe.width, 640);
    assert.equal(probe.height, 360);
    assert.equal(probe.hasAudio, true);
    assert.ok(Math.abs(probe.fps - 30) < 0.1, `fps should be ~30, got ${probe.fps}`);
    assert.ok(probe.durationSec > 2.5 && probe.durationSec < 4, `duration should be ~3s, got ${probe.durationSec}`);

    const output = await transcodeToHls({
      sourcePath,
      workDir,
      mediaAssetId: "00000000-0000-0000-0000-000000000001",
      probe,
      ffmpegBin: FFMPEG_BIN
    });

    // 640x360 只允许 360p 档位（禁止超分）
    assert.deepEqual(
      output.plannedRenditions.map((rendition) => rendition.name),
      ["360p"]
    );
    await assertFileExists(join(workDir, "master.m3u8"));
    await assertFileExists(join(workDir, "360p", "index.m3u8"));
    await assertFileExists(join(workDir, "360p", "seg_0000.ts"));

    const master = await readFile(join(workDir, "master.m3u8"), "utf8");
    assert.ok(master.startsWith("#EXTM3U"));
    assert.ok(master.includes("BANDWIDTH=") && master.includes("RESOLUTION=640x360"));
    assert.ok(master.includes("360p/index.m3u8"));

    const mediaPlaylist = await readFile(join(workDir, "360p", "index.m3u8"), "utf8");
    assert.ok(mediaPlaylist.includes("#EXT-X-TARGETDURATION:"));
    assert.ok(mediaPlaylist.includes("seg_0000.ts"));
    assert.ok(mediaPlaylist.includes("#EXT-X-ENDLIST"));

    // 2s GOP 对齐：3s@30fps 应产生至少 2 个分片
    const segments = (await readdir(join(workDir, "360p"))).filter((name) => name.endsWith(".ts"));
    assert.ok(segments.length >= 2, `expected >=2 segments, got ${segments.length}`);

    // 产物 key 覆盖 master + index + 分片
    const keys = output.artifacts.map((artifact) => artifact.key);
    assert.ok(keys.includes("hls/00000000-0000-0000-0000-000000000001/master.m3u8"));
    assert.ok(keys.includes("hls/00000000-0000-0000-0000-000000000001/360p/index.m3u8"));
    assert.ok(keys.some((key) => key.endsWith(".ts")));
    assert.ok(output.artifacts.every((artifact) => artifact.contentType.length > 0));
  });

  it("probes and transcodes a video without audio track (no error, -an path)", { skip: !ffmpegAvailable && skipReason }, async () => {
    const workDir = await mkdtemp(join(tmpdir(), "hls-smoke-silent-"));
    tempRoot.push(workDir);
    const sourcePath = join(workDir, "source.mp4");
    await generateTestVideo({ outputPath: sourcePath, withAudio: false });

    const probe = await probeVideo(sourcePath, FFMPEG_BIN);
    assert.equal(probe.hasAudio, false);
    assert.equal(probe.width, 640);
    assert.equal(probe.height, 360);

    const output = await transcodeToHls({
      sourcePath,
      workDir,
      mediaAssetId: "00000000-0000-0000-0000-000000000002",
      probe,
      ffmpegBin: FFMPEG_BIN
    });

    assert.deepEqual(
      output.plannedRenditions.map((rendition) => rendition.name),
      ["360p"]
    );
    await assertFileExists(join(workDir, "360p", "index.m3u8"));
    await assertFileExists(join(workDir, "360p", "seg_0000.ts"));

    const master = await readFile(join(workDir, "master.m3u8"), "utf8");
    // 无音轨：BANDWIDTH 仅计入视频码率 700k
    assert.ok(master.includes("BANDWIDTH=700000"), master);
    assert.ok(master.includes("RESOLUTION=640x360"));

    const mediaPlaylist = await readFile(join(workDir, "360p", "index.m3u8"), "utf8");
    assert.ok(mediaPlaylist.includes("#EXT-X-ENDLIST"));
  });

  it("writes a master playlist file through transcodeToHls artifacts", { skip: !ffmpegAvailable && skipReason }, async () => {
    // 交叉验证 storage 上传契约：本地驱动把产物落到 <root>/<key>
    const workDir = await mkdtemp(join(tmpdir(), "hls-smoke-upload-"));
    const storageRoot = join(workDir, "storage");
    tempRoot.push(workDir);
    const sourcePath = join(workDir, "source.mp4");
    await generateTestVideo({ outputPath: sourcePath, withAudio: true });

    const probe = await probeVideo(sourcePath, FFMPEG_BIN);
    const output = await transcodeToHls({
      sourcePath,
      workDir,
      mediaAssetId: "00000000-0000-0000-0000-000000000003",
      probe,
      ffmpegBin: FFMPEG_BIN
    });

    const { LocalStorageAdapter } = await import("../storage.js");
    const adapter = new LocalStorageAdapter(storageRoot);
    await adapter.uploadHlsArtifacts(output.artifacts);

    const uploadedMaster = await readFile(
      join(storageRoot, "hls", "00000000-0000-0000-0000-000000000003", "master.m3u8"),
      "utf8"
    );
    assert.ok(uploadedMaster.includes("360p/index.m3u8"));
    await assertFileExists(
      join(storageRoot, "hls", "00000000-0000-0000-0000-000000000003", "360p", "seg_0000.ts")
    );
  });

  it("skips explicitly when ffmpeg is unavailable", { skip: ffmpegAvailable }, async (t) => {
    // 无 ffmpeg 环境下显式标注跳过原因，保证套件意图清晰
    t.skip(skipReason);
    assert.equal(ffmpegAvailable, false);
  });
});
