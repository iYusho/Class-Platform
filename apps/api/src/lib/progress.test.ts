import { test } from "node:test";
import assert from "node:assert/strict";
import { computeCourseProgressPct, isLessonCompletionReached } from "@class-platform/shared";
import { AppError } from "./errors.js";

/**
 * Progress rules (docs/architecture.md §4):
 * a lesson counts as completed when the valid playhead reaches >= 90% of the
 * duration OR is within the last 10 seconds of the video.
 */
test("isLessonCompletionReached marks >= 90% playback as completed", () => {
  assert.equal(isLessonCompletionReached(900, 1000), true); // exactly 90%
  assert.equal(isLessonCompletionReached(901, 1000), true);
  assert.equal(isLessonCompletionReached(899, 1000), false); // 89.9%
  assert.equal(isLessonCompletionReached(1000, 1000), true);
});

test("isLessonCompletionReached marks <= 10s to the end as completed", () => {
  assert.equal(isLessonCompletionReached(990, 1000), true); // exactly 10s left
  assert.equal(isLessonCompletionReached(995, 1000), true);
  assert.equal(isLessonCompletionReached(985, 1000), true); // 15s left but already >= 90%
  assert.equal(isLessonCompletionReached(880, 1000), false); // 88% and 120s left
});

test("isLessonCompletionReached edge cases", () => {
  assert.equal(isLessonCompletionReached(0, 0), false, "zero-duration lessons never complete");
  assert.equal(isLessonCompletionReached(10, 0), false);
  assert.equal(isLessonCompletionReached(0, 60), false);
  assert.equal(isLessonCompletionReached(54, 60), true); // 90%
  assert.equal(isLessonCompletionReached(53, 60), true); // 7s left (<= 10s rule)
});

test("isLessonCompletionReached uses the >= 90% branch for short videos", () => {
  assert.equal(isLessonCompletionReached(8, 12), true); // within last 10s -> complete
  assert.equal(isLessonCompletionReached(5, 12), true); // 7s left (<= 10s rule)
  assert.equal(isLessonCompletionReached(1, 12), false); // > 10s left and < 90%
});

test("computeCourseProgressPct computes rounded completion percentage", () => {
  assert.equal(computeCourseProgressPct(0, 10), 0);
  assert.equal(computeCourseProgressPct(1, 3), 33);
  assert.equal(computeCourseProgressPct(2, 3), 67);
  assert.equal(computeCourseProgressPct(3, 3), 100);
  assert.equal(computeCourseProgressPct(7, 8), 88);
  assert.equal(computeCourseProgressPct(1, 0), 0, "empty course -> 0%");
  assert.equal(computeCourseProgressPct(5, 0), 0);
});

test("computeCourseProgressPct clamps to 100", () => {
  assert.equal(computeCourseProgressPct(15, 10), 100);
  assert.equal(computeCourseProgressPct(999, 1), 100);
});

test("progress errors use the unified error envelope codes", () => {
  const forbidden = AppError.forbidden("请先加入该课程");
  assert.equal(forbidden.statusCode, 403);
  assert.equal(forbidden.code, "FORBIDDEN");
  const media = AppError.mediaNotReady();
  assert.equal(media.statusCode, 409);
  assert.equal(media.code, "MEDIA_NOT_READY");
  const iam = AppError.iamUnavailable();
  assert.equal(iam.statusCode, 503);
  assert.equal(iam.code, "IAM_UNAVAILABLE");
});
