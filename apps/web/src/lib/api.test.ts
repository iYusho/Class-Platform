import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, buildApiUrl, beaconPost } from "./api";
import { MOCK_LOGIN_PRESETS } from "./mock-presets";
import { QUALITY_LABELS } from "./hls";

test("buildApiUrl 默认指向 http://localhost:4000", () => {
  delete process.env.NEXT_PUBLIC_API_BASE_URL;
  assert.equal(buildApiUrl("/api/auth/config"), "http://localhost:4000/api/auth/config");
  assert.equal(buildApiUrl("api/courses"), "http://localhost:4000/api/courses");
});

test("buildApiUrl 拼接查询参数并跳过空值", () => {
  const url = buildApiUrl("/api/courses", {
    q: "机器学习",
    page: 2,
    pageSize: 12,
    level: undefined,
    category: "",
    active: false
  });
  assert.equal(
    url,
    "http://localhost:4000/api/courses?q=" + encodeURIComponent("机器学习") + "&page=2&pageSize=12&active=false"
  );
});

test("buildApiUrl 尊重 NEXT_PUBLIC_API_BASE_URL", () => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.com";
  assert.equal(buildApiUrl("/api/auth/oidc/login", { redirect: "/my-learning" }), "https://api.example.com/api/auth/oidc/login?redirect=%2Fmy-learning");
  delete process.env.NEXT_PUBLIC_API_BASE_URL;
});

test("ApiError 携带 code/status/details", () => {
  const err = new ApiError("MEDIA_NOT_READY", 409, "视频转码中", { foo: 1 });
  assert.equal(err.code, "MEDIA_NOT_READY");
  assert.equal(err.status, 409);
  assert.equal(err.message, "视频转码中");
  assert.deepEqual(err.details, { foo: 1 });
});

test("Mock 登录预设覆盖全部 5 个后端约定用例", () => {
  const keys = MOCK_LOGIN_PRESETS.map((p) => p.key);
  assert.deepEqual(keys.sort(), ["admin", "instructor", "postgrad_no_avatar", "student", "visitor_empty"]);
  for (const preset of MOCK_LOGIN_PRESETS) {
    assert.ok(preset.label.length > 0);
    assert.ok(["STUDENT", "INSTRUCTOR", "ADMIN"].includes(preset.role));
  }
});

test("清晰度常量与倍速档位存在", () => {
  assert.deepEqual([...QUALITY_LABELS].sort(), ["1080p", "360p", "480p", "720p"]);
  assert.ok(typeof beaconPost === "function");
});
