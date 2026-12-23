# Class-Platform 前后端与 Worker 接口契约

所有 JSON API 统一由 `apps/api` 提供，默认监听 `:4000`。
所有受保护接口优先从 HttpOnly Cookie `cp_session` 读取会话，同时也兼容 `Authorization: Bearer <token>`（便于测试脚本调用）。

## 1. 统一响应与错误格式

- 成功：`200 / 201`，直接返回资源 JSON（列表接口统一 `{ items, total, page, pageSize }`）。
- 错误：`4xx / 5xx`，统一格式：
  ```json
  {
    "error": {
      "code": "FORBIDDEN",
      "message": "Human readable message",
      "details": {}
    }
  }
  ```

## 2. 认证与 IAM 接口 (`/api/auth/*` & `/api/admin/*`)

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/auth/config` | 公开 | 返回 `{ authMode: "mock" \| "oidc", oidcConfigured: boolean }` |
| `GET /api/auth/oidc/login` | 公开 | `oidc` 模式 302 跳转 Keycloak；`mock` 模式支持 `?redirect=/` 或返回引导 |
| `GET /api/auth/oidc/callback` | 公开 | Keycloak 回调校验 `state` / PKCE / JWKS，绑定 `person_id` 并种下 `cp_session` Cookie |
| `POST /api/auth/mock/login` | 仅 `AUTH_MODE=mock` | 传入预设用例或自定义 Claims（`personId`, `sub`, `name`, `role`, `oucId`, `oucUserType`, `personTypes`, `avatarUrl`），创建/同步用户并种下 `cp_session` |
| `POST /api/auth/logout` | 公开 | 清除 `cp_session` Cookie，返回 `{ ok: true, endSessionUrl?: string }` |
| `GET /api/auth/me` | 登录 | 返回当前用户信息 `{ user }` |
| `GET /api/admin/users` | `ADMIN` | 分页搜索平台用户列表（`?q=&role=&page=&pageSize=`） |
| `PATCH /api/admin/users/:id/role` | `ADMIN` | 设置用户角色 `{ role: "STUDENT" \| "INSTRUCTOR" \| "ADMIN" }` |
| `GET /api/admin/iam/people/search` | `ADMIN` | 代理调用 IAM `/directory/people/search`（`?field=student_no\|email\|keycloak_sub\|name&q=`），`mock` 模式返回模拟人员 |
| `POST /api/admin/iam/instructors/preauthorize` | `ADMIN` | 按已知 `personId` + `name` 预创建或更新本地用户并授予 `INSTRUCTOR` 角色 |

## 3. 课程浏览、详情与选课 (`/api/courses/*` & `/api/me/*`)

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/courses` | 公开 | 参数：`q`, `category`, `level`, `sort` (`latest`\|`popular`\|`rating`), `page`, `pageSize`；仅返回 `PUBLISHED` 课程 |
| `GET /api/courses/:slug` | 公开（可选登录） | 返回课程详情、讲师信息、章节目录 `chapters[].lessons[]`、评价汇总及当前用户 `enrolled` 状态与学习进度 |
| `POST /api/courses/:id/enroll` | 登录 | 加入课程（幂等），返回 `{ enrollment }` |
| `GET /api/me/enrollments` | 登录 | 我的学习中心：已选课程列表、总进度、最近学习课时与秒数 |

## 4. 播放鉴权、HLS 代理与进度追踪 (`/api/lessons/*` & `/api/media/*`)

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/lessons/:id/play-info` | 试看公开 / 否则需登录且已选课 | 返回 `{ lesson, course, masterPlaylistUrl, durationSec, lastPositionSec, maxPositionSec, isCompleted, nextLessonId }` |
| `GET /api/media/hls/:mediaAssetId/*` | 签名 Token 鉴权 (`?token=...`) | 代理返回 `master.m3u8`、子 `index.m3u8`（自动改写或透传签名 token）和 `.ts` 分片，正确设置 MIME 与 `CORS` |
| `PUT /api/lessons/:id/progress` | 登录且已选课 | Body: `{ positionSec, durationSec? }`；更新 `lesson_progress`，满足 `>= 90%` 或距结尾 `<= 10s` 时标记完成并重算 `enrollments.progressPct` |
| `POST /api/lessons/:id/progress/beacon` | 登录且已选课 | 与 `PUT` 相同，专供 `navigator.sendBeacon`（`POST` + `text/plain` / `application/json`）页面离开兜底上报 |

## 5. 课堂笔记、课时问答与课程评价

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/lessons/:id/notes` | 登录（或试看公开看公开笔记） | 返回当前用户个人笔记 + 本课时公开笔记，支持 `?scope=mine\|public\|all` |
| `POST /api/lessons/:id/notes` | 登录且已选课 | `{ timestampSec, content, isPublic }` |
| `PATCH /api/notes/:id` / `DELETE /api/notes/:id` | 笔记作者 | 编辑或删除笔记 |
| `GET /api/lessons/:id/questions` | 公开/登录 | 课时问答列表（含回复 `answers`） |
| `POST /api/lessons/:id/questions` | 登录且已选课 | `{ title, content, timestampSec? }` |
| `POST /api/questions/:id/answers` | 登录（讲师/已选课学员） | `{ content }` |
| `PATCH /api/questions/:id/answers/:answerId/accept` | 提问者 / 课程讲师 / `ADMIN` | 采纳答案并标记问题已解决 |
| `GET /api/courses/:id/reviews` | 公开 | 课程评价列表 |
| `POST /api/courses/:id/reviews` | 登录且已选课 | `{ rating: 1..5, comment }`，自动重算课程 `ratingAvg` 与 `reviewCount` |

## 6. 讲师工作台与分片上传 (`/api/instructor/*`)

| 方法与路径 | 权限 | 说明 |
| --- | --- | --- |
| `GET /api/instructor/courses` | `INSTRUCTOR` / `ADMIN` | 获取我授课的课程列表（`ADMIN` 可见全部） |
| `POST /api/instructor/courses` | `INSTRUCTOR` / `ADMIN` | 创建课程（默认 `DRAFT`） |
| `PATCH /api/instructor/courses/:id` | 课程讲师 / `ADMIN` | 更新课程信息或发布状态 `status`（发布时校验至少 1 个课时且绑定媒体均 `READY` 或允许空媒体草稿校验） |
| `POST /api/instructor/courses/:id/chapters` | 课程讲师 / `ADMIN` | 新增章 `{ title }` |
| `PATCH /api/instructor/chapters/:id` / `DELETE` | 课程讲师 / `ADMIN` | 修改标题、重排顺序或删除章 |
| `POST /api/instructor/chapters/:id/lessons` | 课程讲师 / `ADMIN` | 新增课时 `{ title, isFreePreview, mediaAssetId? }` |
| `PATCH /api/instructor/lessons/:id` / `DELETE` | 课程讲师 / `ADMIN` | 修改课时、绑定媒体、调整排序或删除 |
| `PUT /api/instructor/courses/:id/reorder` | 课程讲师 / `ADMIN` | 批量更新章/节 `sortOrder` |
| `GET /api/instructor/media` | `INSTRUCTOR` / `ADMIN` | 获取当前讲师的媒体资源与转码任务列表 |
| `POST /api/instructor/media/upload/init` | `INSTRUCTOR` / `ADMIN` | `{ filename, mimeType, fileSize, totalChunks }` -> `{ uploadId, chunkSize }` |
| `PUT /api/instructor/media/upload/:uploadId/chunk/:index` | `INSTRUCTOR` / `ADMIN` | 上传二进制分片（`application/octet-stream`） |
| `POST /api/instructor/media/upload/:uploadId/complete` | `INSTRUCTOR` / `ADMIN` | 合并分片、写入存储、创建 `MediaAsset` + `TranscodeJob` 并投递 BullMQ 任务 |
| `GET /api/instructor/media/:id/status` | 课程讲师 / `ADMIN` | 查询媒体与最新转码任务状态、进度百分比与错误信息 |
| `POST /api/instructor/media/:id/retry` | 课程讲师 / `ADMIN` | 失败任务重新入队转码 |

## 7. BullMQ 转码任务契约

- 队列名：`hls-transcode`
- Job Name：`transcode-hls`
- Payload：
  ```json
  {
    "mediaAssetId": "uuid",
    "transcodeJobId": "uuid",
    "rawStorageKey": "raw/<mediaAssetId>/source.mp4"
  }
  ```
- 输出存储路径前缀：`hls/<mediaAssetId>/`（含 `master.m3u8` 及各清晰度子目录 `1080p/index.m3u8`、`720p/index.m3u8`、`480p/index.m3u8`、`360p/index.m3u8` 与 `.ts` 分片）。
