import test from "node:test";
import assert from "node:assert/strict";
import { computeCourseProgressPct, isLessonCompletionReached } from "./index.js";

test("isLessonCompletionReached marks complete at >=90% or <=10s remaining", () => {
  assert.equal(isLessonCompletionReached(0, 0), false);
  assert.equal(isLessonCompletionReached(89, 100), false);
  assert.equal(isLessonCompletionReached(90, 100), true);
  assert.equal(isLessonCompletionReached(110, 120), true);
});

test("computeCourseProgressPct computes rounded percentage safely", () => {
  assert.equal(computeCourseProgressPct(0, 0), 0);
  assert.equal(computeCourseProgressPct(1, 3), 33);
  assert.equal(computeCourseProgressPct(3, 3), 100);
});
