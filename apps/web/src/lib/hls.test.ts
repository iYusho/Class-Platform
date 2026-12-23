import assert from "node:assert/strict";
import { test } from "node:test";
import {
  computeResumePosition,
  pickPreferredLevelIndex,
  PLAYBACK_RATES,
  qualityLabelForHeight,
  sanitizePlaybackRate,
  sortQualityLabels
} from "./hls";

test("qualityLabelForHeight 按高度映射清晰度", () => {
  assert.equal(qualityLabelForHeight(1080), "1080p");
  assert.equal(qualityLabelForHeight(1070), "1080p");
  assert.equal(qualityLabelForHeight(720), "720p");
  assert.equal(qualityLabelForHeight(480), "480p");
  assert.equal(qualityLabelForHeight(360), "360p");
  assert.equal(qualityLabelForHeight(240), "360p");
});

test("sortQualityLabels 高分辨率在前且不修改原数组", () => {
  const input = ["360p", "1080p", "720p", "480p", "auto", "1080p"];
  const sorted = sortQualityLabels(input);
  assert.deepEqual(sorted, ["1080p", "1080p", "720p", "480p", "360p", "auto"]);
  assert.deepEqual(input, ["360p", "1080p", "720p", "480p", "auto", "1080p"]);
});

test("pickPreferredLevelIndex 命中偏好清晰度", () => {
  const levels = [{ height: 360 }, { height: 720 }, { height: 1080 }];
  assert.equal(pickPreferredLevelIndex(levels, "720p"), 1);
  assert.equal(pickPreferredLevelIndex(levels, "1080p"), 2);
  assert.equal(pickPreferredLevelIndex(levels, "auto"), -1);
  assert.equal(pickPreferredLevelIndex(levels, null), -1);
  assert.equal(pickPreferredLevelIndex(levels, "2160p"), -1);
  assert.equal(pickPreferredLevelIndex([{ height: undefined }], "720p"), -1);
});

test("sanitizePlaybackRate 只接受预设倍速", () => {
  assert.deepEqual(PLAYBACK_RATES, [0.5, 0.75, 1.0, 1.25, 1.5, 2.0]);
  assert.equal(sanitizePlaybackRate(1.5), 1.5);
  assert.equal(sanitizePlaybackRate("2"), 2.0);
  assert.equal(sanitizePlaybackRate(3.7), null);
  assert.equal(sanitizePlaybackRate("abc"), null);
  assert.equal(sanitizePlaybackRate(null), null);
});

test("computeResumePosition 实现断点续播策略", () => {
  assert.equal(computeResumePosition(null, 600), 0);
  assert.equal(computeResumePosition(3, 600), 0);
  assert.equal(computeResumePosition(95, 600), 95);
  // 接近结尾时从头重播
  assert.equal(computeResumePosition(592, 600), 0);
  assert.equal(computeResumePosition(300.7, 600), 300);
});
