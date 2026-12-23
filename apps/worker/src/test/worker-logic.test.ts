import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseFrameRate } from "../ffprobe.js";
import { contentTypeForExt, LocalStorageAdapter } from "../storage.js";
import { computeOverallProgressPct } from "../transcode.js";

describe("parseFrameRate", () => {
  it("解析分数帧率 30000/1001", () => {
    assert.ok(Math.abs((parseFrameRate("30000/1001") ?? 0) - 29.97) < 0.01);
  });

  it("解析整数帧率", () => {
    assert.equal(parseFrameRate("30/1"), 30);
    assert.equal(parseFrameRate("24"), 24);
  });

  it("无效输入返回 null", () => {
    assert.equal(parseFrameRate("0/0"), null);
    assert.equal(parseFrameRate("abc"), null);
    assert.equal(parseFrameRate(undefined), null);
    assert.equal(parseFrameRate(""), null);
  });
});

describe("contentTypeForExt", () => {
  it("HLS 播放列表与分片使用正确 MIME", () => {
    assert.equal(contentTypeForExt("hls/1/master.m3u8"), "application/vnd.apple-mpegurl");
    assert.equal(contentTypeForExt("hls/1/720p/index.M3U8"), "application/vnd.apple-mpegurl");
    assert.equal(contentTypeForExt("hls/1/720p/seg_0001.ts"), "video/mp2t");
    assert.equal(contentTypeForExt("raw/1/source.mp4"), "video/mp4");
    assert.equal(contentTypeForExt("raw/1/source.bin"), "application/octet-stream");
  });
});

describe("LocalStorageAdapter", () => {
  const adapter = new LocalStorageAdapter("/tmp/local-storage-root");

  it("拒绝越出根目录的存储 key", async () => {
    await assert.rejects(
      adapter.uploadHlsArtifacts([
        { absolutePath: "/tmp/a.ts", key: "../escape.ts", contentType: "video/mp2t" }
      ]),
      /outside root/
    );
  });
});

describe("computeOverallProgressPct", () => {
  it("按档位序号与已编码时长计算整体进度", () => {
    // 3 个档位：第 2 个档位编码完成 -> ((1+1)/3)*99 = 66
    assert.equal(
      computeOverallProgressPct({ renditionIndex: 1, encodedSeconds: 60, durationSec: 60, totalRenditions: 3 }),
      66
    );
  });

  it("部分档位进度按比例折算", () => {
    // ((0 + 15/60) / 3) * 99 = 8.25 -> 8
    assert.equal(
      computeOverallProgressPct({ renditionIndex: 0, encodedSeconds: 15, durationSec: 60, totalRenditions: 3 }),
      8
    );
  });

  it("进度上限为 99，100 留给任务 READY", () => {
    assert.equal(
      computeOverallProgressPct({ renditionIndex: 3, encodedSeconds: 999, durationSec: 60, totalRenditions: 3 }),
      99
    );
  });

  it("无时长或无档位时不产生异常进度", () => {
    assert.equal(
      computeOverallProgressPct({ renditionIndex: 0, encodedSeconds: 10, durationSec: 0, totalRenditions: 2 }),
      0
    );
    assert.equal(
      computeOverallProgressPct({ renditionIndex: 0, encodedSeconds: 10, durationSec: 60, totalRenditions: 0 }),
      0
    );
  });
});
