import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveHlsPath,
  rewriteM3u8Playlist,
  signHlsToken,
  verifyHlsToken
} from "./media-signer.js";

const SECRET = "unit-test-media-signing-secret-0123456789";
const ASSET_ID = "11111111-2222-4333-8444-555555555555";

test("signHlsToken -> verifyHlsToken round trip", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, userId: "u1", secret: SECRET, ttlSeconds: 300 });
  const payload = verifyHlsToken(token, SECRET);
  assert.ok(payload);
  assert.equal(payload.mediaAssetId, ASSET_ID);
  assert.equal(payload.userId, "u1");
  assert.equal(payload.exp - payload.iat, 300);
});

test("verifyHlsToken rejects tokens for a different media asset", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET });
  assert.equal(verifyHlsToken(token, SECRET, { mediaAssetId: "99999999-9999-4999-8999-999999999999" }), null);
  assert.ok(verifyHlsToken(token, SECRET, { mediaAssetId: ASSET_ID }));
});

test("verifyHlsToken rejects expired and tampered tokens", () => {
  const now = 1_700_000_000_000;
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET, ttlSeconds: 10, nowMs: now });
  assert.equal(verifyHlsToken(token, SECRET, { mediaAssetId: ASSET_ID, nowMs: now + 11_000 }), null);
  assert.ok(verifyHlsToken(token, SECRET, { mediaAssetId: ASSET_ID, nowMs: now + 9_000 }));
  assert.equal(verifyHlsToken(`${token}x`, SECRET), null);
  assert.equal(verifyHlsToken("garbage", SECRET), null);
});

test("resolveHlsPath resolves relative segment paths against the playlist directory", () => {
  assert.equal(resolveHlsPath("master.m3u8", "720p/index.m3u8"), "720p/index.m3u8");
  assert.equal(resolveHlsPath("720p/index.m3u8", "seg0.ts"), "720p/seg0.ts");
  assert.equal(resolveHlsPath("720p/index.m3u8", "../480p/index.m3u8"), "480p/index.m3u8");
  assert.equal(resolveHlsPath("720p/index.m3u8", "./seg-1.ts"), "720p/seg-1.ts");
});

const MASTER_PLAYLIST = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720",
  "720p/index.m3u8",
  "#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=854x480",
  "480p/index.m3u8",
  "",
  ""
].join("\n");

const VARIANT_PLAYLIST = [
  "#EXTM3U",
  "#EXT-X-VERSION:3",
  "#EXT-X-TARGETDURATION:6",
  "#EXTINF:6.000000,",
  "seg-000.ts",
  "#EXTINF:6.000000,",
  "seg-001.ts",
  "#EXT-X-ENDLIST"
].join("\n");

test("rewriteM3u8Playlist rewrites variant URIs in a master playlist", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET });
  const rewritten = rewriteM3u8Playlist(MASTER_PLAYLIST, {
    mediaAssetId: ASSET_ID,
    token,
    playlistPath: "master.m3u8",
    apiBaseUrl: "http://localhost:4000"
  });
  const lines = rewritten.split("\n");
  assert.ok(lines.some((line) => line.startsWith("#EXT-X-STREAM-INF")));
  assert.ok(
    lines.includes(`http://localhost:4000/api/media/hls/${ASSET_ID}/720p/index.m3u8?token=${token}`)
  );
  assert.ok(
    lines.includes(`http://localhost:4000/api/media/hls/${ASSET_ID}/480p/index.m3u8?token=${token}`)
  );
  // tags must not be mangled
  assert.ok(rewritten.includes("#EXTM3U"));
  assert.ok(rewritten.includes("#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720"));
});

test("rewriteM3u8Playlist rewrites segment URIs inside variant playlists", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET });
  const rewritten = rewriteM3u8Playlist(VARIANT_PLAYLIST, {
    mediaAssetId: ASSET_ID,
    token,
    playlistPath: "720p/index.m3u8",
    apiBaseUrl: "http://localhost:4000"
  });
  assert.ok(
    rewritten.includes(`http://localhost:4000/api/media/hls/${ASSET_ID}/720p/seg-000.ts?token=${token}`)
  );
  assert.ok(
    rewritten.includes(`http://localhost:4000/api/media/hls/${ASSET_ID}/720p/seg-001.ts?token=${token}`)
  );
  assert.ok(rewritten.includes("#EXT-X-ENDLIST"));
});

test("rewriteM3u8Playlist rewrites URI=\"...\" attributes and keeps absolute URLs", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET });
  const input = [
    "#EXTM3U",
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="aud0",URI="audio/track.m3u8"',
    "https://cdn.example.com/absolute/playlist.m3u8",
    "//protocol-relative/playlist.m3u8"
  ].join("\n");
  const rewritten = rewriteM3u8Playlist(input, {
    mediaAssetId: ASSET_ID,
    token,
    playlistPath: "master.m3u8",
    apiBaseUrl: "http://localhost:4000"
  });
  assert.ok(
    rewritten.includes(
      `URI="http://localhost:4000/api/media/hls/${ASSET_ID}/audio/track.m3u8?token=${token}"`
    )
  );
  assert.ok(rewritten.includes("https://cdn.example.com/absolute/playlist.m3u8"));
  assert.ok(rewritten.includes("//protocol-relative/playlist.m3u8"));
});

test("rewritten URLs are playable with the same token (self-consistency)", () => {
  const token = signHlsToken({ mediaAssetId: ASSET_ID, secret: SECRET, ttlSeconds: 600 });
  const rewritten = rewriteM3u8Playlist(MASTER_PLAYLIST, {
    mediaAssetId: ASSET_ID,
    token,
    playlistPath: "master.m3u8",
    apiBaseUrl: "http://localhost:4000"
  });
  const variantLine = rewritten
    .split("\n")
    .find((line) => line.includes("/api/media/hls/"))!;
  const url = new URL(variantLine);
  assert.equal(
    url.pathname,
    `/api/media/hls/${ASSET_ID}/720p/index.m3u8`
  );
  assert.equal(url.searchParams.get("token"), token);
  assert.ok(verifyHlsToken(url.searchParams.get("token")!, SECRET, { mediaAssetId: ASSET_ID }));
});
