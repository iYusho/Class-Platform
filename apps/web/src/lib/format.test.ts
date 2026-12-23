import assert from "node:assert/strict";
import { test } from "node:test";
import { formatDateTime, formatDuration, formatDurationCN, formatRelativeTime } from "./format";

test("formatDuration 输出 mm:ss", () => {
  assert.equal(formatDuration(0), "00:00");
  assert.equal(formatDuration(45), "00:45");
  assert.equal(formatDuration(754), "12:34");
  assert.equal(formatDuration(3599), "59:59");
});

test("formatDuration 超过一小时输出 h:mm:ss", () => {
  assert.equal(formatDuration(3600), "1:00:00");
  assert.equal(formatDuration(3754), "1:02:34");
});

test("formatDuration 对非法输入兜底", () => {
  assert.equal(formatDuration(-5), "00:00");
  assert.equal(formatDuration(Number.NaN), "00:00");
  assert.equal(formatDuration(Number.POSITIVE_INFINITY), "00:00");
});

test("formatDurationCN 输出中文时长", () => {
  assert.equal(formatDurationCN(45), "45 秒");
  assert.equal(formatDurationCN(600), "10 分钟");
  assert.equal(formatDurationCN(11520), "3 小时 12 分钟");
  assert.equal(formatDurationCN(3600), "1 小时");
});

test("formatDateTime 格式化为 yyyy-MM-dd HH:mm", () => {
  // 用本地时间构造再取 ISO，保证在任何时区下都成立
  const local = new Date(2026, 2, 14, 9, 30);
  assert.equal(formatDateTime(local.toISOString()), "2026-03-14 09:30");
  assert.equal(formatDateTime(null), "");
  assert.equal(formatDateTime("not-a-date"), "");
});

test("formatRelativeTime 输出相对时间", () => {
  const now = Date.now();
  assert.equal(formatRelativeTime(new Date(now - 30_000).toISOString()), "刚刚");
  assert.equal(formatRelativeTime(new Date(now - 3 * 60_000).toISOString()), "3 分钟前");
  assert.equal(formatRelativeTime(new Date(now - 2 * 3600_000).toISOString()), "2 小时前");
  assert.equal(formatRelativeTime(new Date(now - 3 * 86_400_000).toISOString()), "3 天前");
  // 超过 7 天回退为绝对日期
  assert.equal(formatRelativeTime(new Date(now - 30 * 86_400_000).toISOString()).length >= 10, true);
});
