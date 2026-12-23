# Class-Platform 在线网课平台

基于 TypeScript Monorepo 构建的现代化在线课程平台，支持 **HLS (m3u8) 自适应码率在线观看**、**WebRTC P2P 协同分发加速（Novage `p2p-media-loader`）**、断点续播与学习进度追踪、讲师大文件分片上传与异步 FFmpeg 转码、带时间戳的课堂笔记/问答/评价，以及 **ITStudio IAM（Keycloak OIDC SSO）** 统一认证接入。

## 仓库结构

```text
Class-Platform/
├── apps/
│   ├── web/                 # Next.js (App Router) 前端门户、HLS 播放器、学习中心、讲师/管理后台
│   ├── api/                 # Fastify REST API (认证、课程、选课、播放鉴权、分片上传、笔记问答)
│   └── worker/              # BullMQ + FFmpeg 异步多码率 HLS 转码 Worker
├── packages/
│   ├── db/                  # Prisma Schema、数据库连接与 Seed 脚本
│   └── shared/              # 共享 TypeScript 类型、Zod 校验 Schema、错误码与常量
├── docs/
│   ├── architecture.md      # 系统总体架构设计文档
│   └── api-contract.md      # 前后端与 Worker 接口契约规范
├── scripts/
│   └── generate-test-videos.sh  # FFmpeg 生成带时间码的联调测试短视频
└── docker-compose.yml       # PostgreSQL + Redis + MinIO 本地编排
```

## 快速开始

1. 复制环境变量：`cp .env.example .env`
2. 启动基础设施：`docker compose up -d`
3. 安装依赖并初始化数据库：
   ```bash
   npm install
   npm run db:generate
   npm run db:push
   npm run db:seed
   ```
4. 启动各服务：
   - API：`npm run dev:api`（默认 `http://localhost:4000`）
   - Worker：`npm run dev:worker`
   - Web：`npm run dev:web`（默认 `http://localhost:3000`）
5. 生成联调测试视频（需安装 `ffmpeg`）：
   ```bash
   ./scripts/generate-test-videos.sh
   ```
