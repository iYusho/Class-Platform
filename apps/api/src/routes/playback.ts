import type { FastifyInstance } from "fastify";
import { ReportProgressSchema, computeCourseProgressPct, isLessonCompletionReached } from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import type { ApiEnv } from "../env.js";
import { signHlsToken, verifyHlsToken, rewriteM3u8Playlist } from "../lib/media-signer.js";
import { createStorageFromEnv } from "../lib/storage.js";
import { getOptionalUser, hasCourseAccess, requireEnrollment, requireUser } from "../lib/request-auth.js";
import { listOrderedLessons } from "./courses.js";

const SAFE_HLS_PATH = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/;

export async function playbackRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;
  const storage = createStorageFromEnv(env);
  await storage.ensureReady();

  app.get("/api/lessons/:id/play-info", async (request) => {
    const { id } = request.params as { id: string };
    const lesson = await prisma.lesson.findUnique({
      where: { id },
      include: {
        course: { select: { id: true, title: true, slug: true, instructorId: true } },
        mediaAsset: true
      }
    });
    if (!lesson) {
      throw AppError.notFound("课时不存在");
    }
    const mediaAsset = lesson.mediaAsset;
    if (!mediaAsset || mediaAsset.status !== "READY" || !mediaAsset.hlsMasterKey) {
      throw AppError.mediaNotReady();
    }

    const user = await getOptionalUser(request, prisma, env);
    // Free preview is public; otherwise the viewer must be enrolled (or own/admin the course).
    const hasAccess =
      lesson.isFreePreview ||
      (user !== null && (await hasCourseAccess(prisma, user, lesson.courseId)));
    if (!hasAccess) {
      throw user
        ? AppError.forbidden("请先加入该课程后再观看")
        : AppError.unauthorized("该课时需要登录并加入课程后观看");
    }

    const progress = user
      ? await prisma.lessonProgress.findUnique({
          where: { userId_lessonId: { userId: user.id, lessonId: lesson.id } }
        })
      : null;

    const ordered = await listOrderedLessons(prisma, lesson.courseId);
    const index = ordered.findIndex((item) => item.id === lesson.id);
    const nextLesson = index >= 0 ? (ordered[index + 1] ?? null) : null;

    const token = signHlsToken({
      mediaAssetId: mediaAsset.id,
      userId: user?.id ?? null,
      secret: env.mediaSigningSecret,
      ttlSeconds: env.mediaTokenTtlSeconds
    });
    const masterPlaylistUrl = `${env.apiBaseUrl}/api/media/hls/${mediaAsset.id}/master.m3u8?token=${encodeURIComponent(token)}`;

    return {
      lesson: {
        id: lesson.id,
        title: lesson.title,
        description: lesson.description,
        isFreePreview: lesson.isFreePreview,
        chapterId: lesson.chapterId
      },
      course: lesson.course,
      masterPlaylistUrl,
      durationSec: lesson.durationSec || mediaAsset.durationSec,
      lastPositionSec: progress?.lastPositionSec ?? 0,
      maxPositionSec: progress?.maxPositionSec ?? 0,
      isCompleted: progress?.isCompleted ?? false,
      nextLessonId: nextLesson?.id ?? null
    };
  });

  app.get("/api/media/hls/:mediaAssetId/*", async (request, reply) => {
    const params = request.params as { mediaAssetId: string; "*": string };
    const token = (request.query as { token?: string }).token ?? "";
    const payload = verifyHlsToken(token, env.mediaSigningSecret, { mediaAssetId: params.mediaAssetId });
    if (!payload) {
      throw AppError.forbidden("播放签名无效或已过期，请重新获取播放信息");
    }

    const relativePath = params["*"];
    if (!relativePath || !SAFE_HLS_PATH.test(relativePath) || relativePath.includes("..")) {
      throw AppError.notFound("非法的媒体路径");
    }

    const storageKey = `hls/${params.mediaAssetId}/${relativePath}`;
    let data: Buffer;
    try {
      data = await storage.readObject(storageKey);
    } catch (error) {
      throw AppError.notFound(`媒体对象不存在: ${error instanceof Error ? error.message : String(error)}`);
    }

    const corsOrigin = env.corsOrigin === "*" ? "*" : env.corsOrigin;
    reply.header("access-control-allow-origin", corsOrigin);
    reply.header("access-control-allow-credentials", "true");

    if (relativePath.endsWith(".m3u8")) {
      const playlistPath = relativePath;
      const rewritten = rewriteM3u8Playlist(data.toString("utf8"), {
        mediaAssetId: params.mediaAssetId,
        token,
        playlistPath,
        apiBaseUrl: env.apiBaseUrl
      });
      reply.header("content-type", "application/vnd.apple.mpegurl");
      reply.header("cache-control", "no-store");
      return reply.send(rewritten);
    }

    const contentType = relativePath.endsWith(".ts")
      ? "video/mp2t"
      : relativePath.endsWith(".vtt")
        ? "text/vtt"
        : "application/octet-stream";
    reply.header("content-type", contentType);
    reply.header("cache-control", "public, max-age=86400");
    return reply.send(data);
  });

  const reportProgress = async (request: import("fastify").FastifyRequest, reply: import("fastify").FastifyReply) => {
    const user = await requireUser(request, prisma, env);
    // sendBeacon may arrive as text/plain; the app registers a parser that
    // JSON-parses the raw string, so request.body is the decoded object either way.
    const body = parseWith(ReportProgressSchema, request.body ?? {});
    const { id } = request.params as { id: string };

    const lesson = await prisma.lesson.findUnique({
      where: { id },
      include: { course: { select: { id: true, lessonCount: true } } }
    });
    if (!lesson) {
      throw AppError.notFound("课时不存在");
    }
    await requireEnrollment(prisma, user.id, lesson.courseId);

    const durationSec = body.durationSec ?? lesson.durationSec;
    const existing = await prisma.lessonProgress.findUnique({
      where: { userId_lessonId: { userId: user.id, lessonId: lesson.id } }
    });

    const positionSec = Math.floor(body.positionSec);
    const isCompleted = (existing?.isCompleted ?? false) || isLessonCompletionReached(body.positionSec, durationSec);
    const maxPositionSec = Math.max(existing?.maxPositionSec ?? 0, positionSec);

    const progress = await prisma.lessonProgress.upsert({
      where: { userId_lessonId: { userId: user.id, lessonId: lesson.id } },
      update: { lastPositionSec: positionSec, maxPositionSec, isCompleted, courseId: lesson.courseId },
      create: {
        userId: user.id,
        lessonId: lesson.id,
        courseId: lesson.courseId,
        lastPositionSec: positionSec,
        maxPositionSec,
        isCompleted
      }
    });

    const completedCount = await prisma.lessonProgress.count({
      where: { userId: user.id, courseId: lesson.courseId, isCompleted: true }
    });
    const progressPct = computeCourseProgressPct(completedCount, lesson.course.lessonCount);

    await prisma.enrollment.update({
      where: { userId_courseId: { userId: user.id, courseId: lesson.courseId } },
      data: {
        progressPct,
        lastLessonId: lesson.id,
        lastStudiedAt: new Date()
      }
    });

    return reply.send({
      progress: {
        lessonId: lesson.id,
        lastPositionSec: progress.lastPositionSec,
        maxPositionSec: progress.maxPositionSec,
        isCompleted: progress.isCompleted
      },
      progressPct
    });
  };

  app.put("/api/lessons/:id/progress", reportProgress);
  // navigator.sendBeacon fallback (POST + text/plain or application/json)
  app.post("/api/lessons/:id/progress/beacon", reportProgress);
}
