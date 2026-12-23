import test from "node:test";
import assert from "node:assert/strict";
import {
  computeP2PRatioPct,
  createInitialP2PStats,
  deriveP2PSwarmId,
  formatBytes,
  parseTrackerList
} from "./p2p";

test("deriveP2PSwarmId 对不同 token 和不同域名的同一媒体资源生成一致 swarmId", () => {
  const urlA = "http://localhost:4000/api/media/hls/550e8400-e29b-41d4-a716-446655440000/master.m3u8?token=tokenA";
  const urlB = "https://class.itouc.cn/api/media/hls/550e8400-e29b-41d4-a716-446655440000/master.m3u8?token=tokenB";
  assert.equal(deriveP2PSwarmId(urlA), "class-platform:hls:550e8400-e29b-41d4-a716-446655440000");
  assert.equal(deriveP2PSwarmId(urlB), deriveP2PSwarmId(urlA));
});

test("deriveP2PSwarmId 对普通 m3u8 剥离 query 参数", () => {
  assert.equal(
    deriveP2PSwarmId("https://cdn.example.com/videos/demo/master.m3u8?exp=123&sig=abc"),
    "https://cdn.example.com/videos/demo/master.m3u8"
  );
});

test("parseTrackerList 正确解析合法 ws/wss tracker 列表", () => {
  assert.equal(parseTrackerList(undefined), undefined);
  assert.equal(parseTrackerList("   "), undefined);
  assert.deepEqual(
    parseTrackerList("wss://tracker1.example.com, https://ignored.com  wss://tracker2.example.com"),
    ["wss://tracker1.example.com", "wss://tracker2.example.com"]
  );
});

test("computeP2PRatioPct 与 formatBytes 统计计算正确", () => {
  const stats = createInitialP2PStats();
  assert.equal(computeP2PRatioPct(stats), 0);
  assert.equal(computeP2PRatioPct({ p2pBytes: 750, httpBytes: 250 }), 75);
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(5 * 1024 * 1024), "5.0 MB");
});
