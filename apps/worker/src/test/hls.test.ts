import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildFfmpegArgs,
  buildMasterPlaylist,
  parseFfmpegTimeProgress,
  resolveRenditionWidths,
  selectRenditions
} from "../hls.js";
import { HLS_RENDITION_LADDER } from "@class-platform/shared";

function names(renditions: readonly { name: string }[]): string[] {
  return renditions.map((rendition) => rendition.name);
}

describe("selectRenditions", () => {
  it("1080p 源输出 1080p + 720p + 480p，且禁止超分", () => {
    const renditions = selectRenditions(1080);
    assert.deepEqual(names(renditions), ["1080p", "720p", "480p"]);
  });

  it("1080p 边界：高于 1080 时仍从 1080p 开始", () => {
    const renditions = selectRenditions(2160);
    assert.deepEqual(names(renditions), ["1080p", "720p", "480p"]);
  });

  it("1080p 上边界：1079p 不得包含 1080p 档位", () => {
    const renditions = selectRenditions(1079);
    assert.deepEqual(names(renditions), ["720p", "480p", "360p"]);
  });

  it("720p 源输出 720p + 480p + 360p", () => {
    const renditions = selectRenditions(720);
    assert.deepEqual(names(renditions), ["720p", "480p", "360p"]);
  });

  it("720p 上边界：719p 不包含 720p 档位", () => {
    const renditions = selectRenditions(719);
    assert.deepEqual(names(renditions), ["480p", "360p"]);
  });

  it("480p 源输出 480p + 360p", () => {
    const renditions = selectRenditions(480);
    assert.deepEqual(names(renditions), ["480p", "360p"]);
  });

  it("360p 源输出 360p 单档位", () => {
    const renditions = selectRenditions(360);
    assert.deepEqual(names(renditions), ["360p"]);
  });

  it("低于 360p 的源保留 360p 保底单档位", () => {
    const renditions = selectRenditions(240);
    assert.deepEqual(names(renditions), ["360p"]);
    assert.equal(renditions[0]?.videoBitrateKbps, 700);
  });

  it("档位顺序与 HLS_RENDITION_LADDER 一致（从高到低）", () => {
    const renditions = selectRenditions(1080);
    const ladderOrder = HLS_RENDITION_LADDER.map((rendition) => rendition.name);
    const picked = renditions.map((rendition) => rendition.name);
    assert.deepEqual(
      picked,
      ladderOrder.filter((name) => picked.includes(name))
    );
  });

  it("非法高度抛错", () => {
    assert.throws(() => selectRenditions(0));
    assert.throws(() => selectRenditions(-1));
    assert.throws(() => selectRenditions(Number.NaN));
  });
});

describe("resolveRenditionWidths", () => {
  it("按源宽高比解析目标宽度", () => {
    const planned = resolveRenditionWidths(1920, 1080, selectRenditions(1080));
    assert.equal(planned[0]?.width, 1920);
    assert.equal(planned[1]?.width, 1280);
    assert.equal(planned[2]?.width, 854);
  });

  it("宽度始终为偶数（H.264 编码要求）", () => {
    const planned = resolveRenditionWidths(853, 480, selectRenditions(480));
    for (const rendition of planned) {
      assert.equal(rendition.width % 2, 0, `width ${rendition.width} should be even`);
    }
    // 480p 保持源宽（853 -> 854 偶数化，不放大高度）
    assert.equal(planned[0]?.width, 854);
    assert.equal(planned[0]?.height, 480);
  });

  it("非法源宽度抛错", () => {
    assert.throws(() => resolveRenditionWidths(0, 480, selectRenditions(480)));
    assert.throws(() => resolveRenditionWidths(-100, 480, selectRenditions(480)));
  });
});

describe("buildFfmpegArgs", () => {
  const baseOptions = {
    sourcePath: "/tmp/work/source.mp4",
    outDir: "/tmp/work",
    rendition: { name: "720p" as const, height: 720, videoBitrateKbps: 2800, maxrateKbps: 2996, bufsizeKbps: 4200, audioBitrateKbps: 128, width: 1280 },
    fps: 30
  };

  it("有音轨：2s 关键帧对齐 + AAC 音频 + hls 输出", () => {
    const args = buildFfmpegArgs({ ...baseOptions, hasAudio: true });
    const joined = args.join(" ");

    // 2s GOP 对齐：30fps * 2s = 60
    assert.ok(args.includes("-g") && args[args.indexOf("-g") + 1] === "60");
    assert.ok(args.includes("-keyint_min") && args[args.indexOf("-keyint_min") + 1] === "60");
    assert.ok(args.includes("-sc_threshold") && args[args.indexOf("-sc_threshold") + 1] === "0");
    assert.ok(args.includes("-hls_time") && args[args.indexOf("-hls_time") + 1] === "2");

    // 视频码率参数
    assert.ok(joined.includes("scale=-2:720"));
    assert.ok(args.includes("-b:v") && args[args.indexOf("-b:v") + 1] === "2800k");
    assert.ok(args.includes("-maxrate") && args[args.indexOf("-maxrate") + 1] === "2996k");
    assert.ok(args.includes("-bufsize") && args[args.indexOf("-bufsize") + 1] === "4200k");

    // 音频编码
    assert.ok(args.includes("-c:a") && args[args.indexOf("-c:a") + 1] === "aac");
    assert.ok(args.includes("-b:a") && args[args.indexOf("-b:a") + 1] === "128k");
    assert.ok(!args.includes("-an"));

    // 分片与 playlist 输出
    assert.ok(joined.includes("720p/seg_%04d.ts"));
    assert.equal(args[args.indexOf("-f") + 1], "hls");
    assert.equal(args[args.length - 1], "/tmp/work/720p/index.m3u8");
    assert.equal(args[0], "-y");
    assert.ok(args.includes("-i") && args[args.indexOf("-i") + 1] === "/tmp/work/source.mp4");
  });

  it("无音轨：使用 -an 且不包含音频编码参数（不报错）", () => {
    const args = buildFfmpegArgs({ ...baseOptions, hasAudio: false });
    assert.ok(args.includes("-an"));
    assert.ok(!args.includes("-c:a"));
    assert.ok(!args.includes("-b:a"));
  });

  it("GOP 随帧率变化（24fps -> 48）", () => {
    const args = buildFfmpegArgs({ ...baseOptions, hasAudio: true, fps: 24 });
    assert.equal(args[args.indexOf("-g") + 1], "48");
    assert.equal(args[args.indexOf("-keyint_min") + 1], "48");
  });
});

describe("buildMasterPlaylist", () => {
  const planned = resolveRenditionWidths(1920, 1080, selectRenditions(1080));

  it("有音轨：BANDWIDTH 计入视频 + 音频码率，RESOLUTION 正确", () => {
    const playlist = buildMasterPlaylist(planned, { hasAudio: true });
    const lines = playlist.split("\n");

    assert.ok(lines[0] === "#EXTM3U");
    assert.ok(lines[1] === "#EXT-X-VERSION:3");
    // 1080p: (5000 + 192) kbps = 5192000
    assert.ok(
      lines.some((line) => line.includes("BANDWIDTH=5192000") && line.includes("RESOLUTION=1920x1080"))
    );
    // 480p: (1200 + 128) kbps = 1328000, 1920x1080 -> 854x480
    assert.ok(
      lines.some((line) => line.includes("BANDWIDTH=1328000") && line.includes("RESOLUTION=854x480"))
    );
    assert.ok(lines.includes("1080p/index.m3u8"));
    assert.ok(lines.includes("480p/index.m3u8"));
    assert.ok(!lines.some((line) => line.includes("360p")));
  });

  it("无音轨：BANDWIDTH 仅计入视频码率", () => {
    const playlist = buildMasterPlaylist(planned, { hasAudio: false });
    assert.ok(playlist.includes("BANDWIDTH=5000000"));
    assert.ok(!playlist.includes("BANDWIDTH=5192000"));
  });
});

describe("parseFfmpegTimeProgress", () => {
  it("解析常规 progress 行", () => {
    assert.equal(
      parseFfmpegTimeProgress("frame=  120 fps= 30 q=28.0 size=    1024kB time=00:00:04.10 bitrate= 100.0kbits/s speed=1x"),
      4.1
    );
  });

  it("解析带毫秒与分钟的时长", () => {
    assert.equal(parseFfmpegTimeProgress("time=00:01:00.00"), 60);
    assert.equal(parseFfmpegTimeProgress("time=01:02:03.456"), 3723.456);
  });

  it("无 time= 或不可解析时返回 null", () => {
    assert.equal(parseFfmpegTimeProgress("frame=  10 fps=0.0 q=-1.0 Lsize=N/A"), null);
    assert.equal(parseFfmpegTimeProgress("time=N/A"), null);
    assert.equal(parseFfmpegTimeProgress(""), null);
  });

  it("两位毫秒自动补齐为千分位", () => {
    assert.equal(parseFfmpegTimeProgress("time=00:00:01.50"), 1.5);
  });
});
