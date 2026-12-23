# Class-Platform 系统架构设计

本文档为 `Class-Platform` 在线网课平台的架构基线，约束前端（`apps/web`）、业务 API（`apps/api`）、异步转码 Worker（`apps/worker`）与公共包（`packages/db`、`packages/shared`）的边界与演进规范。

## 1. 技术栈选型

- **前端 (`apps/web`)**：Next.js (App Router, TypeScript) + Tailwind CSS + `hls.js` + `p2p-media-loader-hlsjs`（WebRTC P2P 分片协同加速，Safari 原生 HLS 兜底）
- **后端 API (`apps/api`)**：Fastify + TypeScript + Zod + `openid-client`
- **异步转码 Worker (`apps/worker`)**：Node.js + BullMQ (Redis) + `ffmpeg` / `ffprobe`
- **数据库与 ORM (`packages/db`)**：PostgreSQL 16 + Prisma
- **对象存储与缓存**：MinIO（S3 兼容，生产可切换 OSS/S3 + CDN）+ Redis 7

## 2. 总体架构

```mermaid
flowchart TD
    User["学员 / 讲师 / 管理员浏览器"] -->|"Next.js SSR / 页面"| Web["apps/web (Next.js App Router)"]
    User -->|"REST API (HttpOnly Cookie)"| API["apps/api (Fastify)"]
    User -->|"签名 HLS 代理或 CDN (.m3u8 / .ts)"| Media["媒体分发 (API 签名代理 / MinIO / CDN)"]
    API -->|"Prisma ORM"| DB["PostgreSQL"]
    API -->|"BullMQ 队列 & 上传/进度缓存"| Redis["Redis"]
    API -->|"分片写入 & 原始文件管理"| S3["MinIO / S3 (或本地存储回退)"]
    Redis -->|"消费 hls-transcode 队列"| Worker["apps/worker (BullMQ + FFmpeg)"]
    Worker -->|"拉取原始视频 / 上传多码率 HLS"| S3
    Worker -->|"更新 MediaAsset & TranscodeJob"| DB
```

## 3. ITStudio IAM / OIDC 接入约束

1. **登录流程**：接入 Keycloak（`https://sso.itouc.cn/realms/<Realm>`），使用 **Authorization Code + PKCE (S256)**，由 `apps/api` 作为 Confidential Client 完成换票与 JWKS 验签；禁止开启 Direct Access Grants。
2. **身份主键**：必须以 **`person_id`（UUID）** 与 **`user_identities(issuer, subject)`** 绑定本地用户，严禁按姓名、`email` 或学工号 `ouc_id` 合并账号。
3. **上游字段兼容**：`email`、`ouc_id`、`ouc_real_profile_picture`（仅本科生有值）均允许为空，前端必须提供默认头像兜底。
4. **权限隔离**：`person_types`、`affiliations`、`ouc_user_type` 与 Keycloak Realm Role 均不得直接当作平台权限。平台内部角色为 `STUDENT`、`INSTRUCTOR`（由 `ADMIN` 在后台指定）、`ADMIN`；OIDC 登录同步资料时不得覆盖已授予的本地角色。
5. **Mock 模式**：开发与测试阶段支持 `AUTH_MODE=mock`（生产禁止），提供可切换角色与缺失字段边界用例的模拟登录。

## 4. HLS 转码与播放安全

- **多码率自适应（禁止超分）**：
  - `>= 1080p`：输出 `1080p` + `720p` + `480p`
  - `>= 720p`：输出 `720p` + `480p` + `360p`
  - `< 720p`：输出原分辨率档位（`480p` / `360p`）
- **关键帧对齐**：`fps` 对齐 `2s` GOP（`-g 60 -keyint_min 60 -sc_threshold 0`），保证 `hls.js` ABR 无缝切流。
- **鉴权前置**：播放前调用 `GET /api/lessons/:id/play-info`，校验媒体 `READY` 及选课状态（或 `isFreePreview`），随后返回短期 HMAC 签名的 `/api/media/hls/:mediaAssetId/...` 代理地址（通过 query token 传递短期签名，自动覆盖 `master.m3u8`、子 `index.m3u8` 和 `.ts` 分片）。
- **学习进度完成判定**：有效播放位置达到课时时长 `>= 90%`（或距结尾 `<= 10s`）时标记 `isCompleted = true`，并自动重算课程总进度百分比 `enrollments.progressPct`。
