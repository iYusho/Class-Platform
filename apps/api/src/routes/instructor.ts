import { createWriteStream, createReadStream } from "node:fs";
import { mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  CreateChapterSchema,
  CreateCourseSchema,
  CreateLessonSchema,
  DEFAULT_CHUNK_SIZE_BYTES,
  HLS_JOB_NAME,
  HlsTranscodeJobPayload,
  InitUploadSchema,
  ReorderCourseSchema,
  UpdateChapterSchema,
  UpdateCourseSchema,
  UpdateLessonSchema
} from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import type { ApiEnv } from "../env.js";
import { ensureRole, requireUser } from "../lib/request-auth.js";
import { createStorageFromEnv, sanitizeFilename } from "../lib/storage.js";
import { enqueueHlsTranscode } from "../lib/queue.js";

const transcodeJobInclude = {
  transcodeJobs: {
    orderBy: { createdAt: "desc" as const },
    take: 1
  }
};

/** Slugify an arbitrary (possibly Chinese) title; falls back to a random slug. */
export function slugifyCourseTitle(title: string): string {
  const ascii = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
  if (ascii.length >= 2) return ascii;
  return `course-${randomUUID().slice(0, 8)}`;
}

export async function instructorRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;
  const storage = createStorageFromEnv(env);
  await storage.ensureReady();
  await mkdir(env.uploadsDir, { recursive: true });

  const requireInstructor = async (request: FastifyRequest) => {
    const user = await requireUser(request, prisma, env);
    ensureRole(user, ["INSTRUCTOR", "ADMIN"]);
    return user;
  };

  /** Load the course and enforce instructor ownership (ADMIN may touch anything). */
  const requireCourseOwner = async (request: FastifyRequest, courseId: string) => {
    const user = await requireInstructor(request);
    const course = await prisma.course.findUnique({ where: { id: courseId } });
    if (!course) throw AppError.notFound("课程不存在");
    if (user.role !== "ADMIN" && course.instructorId !== user.id) {
      throw AppError.forbidden("只能管理自己创建的课程");
    }
    return { user, course };
  };

  const requireChapterOwner = async (request: FastifyRequest, chapterId: string) => {
    const chapter = await prisma.chapter.findUnique({ where: { id: chapterId } });
    if (!chapter) throw AppError.notFound("章节不存在");
    const { course } = await requireCourseOwner(request, chapter.courseId);
    return { chapter, course };
  };

  const requireLessonOwner = async (request: FastifyRequest, lessonId: string) => {
    const lesson = await prisma.lesson.findUnique({ where: { id: lessonId } });
    if (!lesson) throw AppError.notFound("课时不存在");
    const { course } = await requireCourseOwner(request, lesson.courseId);
    return { lesson, course };
  };

  const requireMediaOwner = async (request: FastifyRequest, mediaAssetId: string) => {
    const user = await requireInstructor(request);
    const asset = await prisma.mediaAsset.findUnique({
      where: { id: mediaAssetId },
      include: transcodeJobInclude
    });
    if (!asset) throw AppError.notFound("媒体资源不存在");
    if (user.role !== "ADMIN" && asset.uploaderId !== user.id) {
      throw AppError.forbidden("只能操作自己上传的媒体资源");
    }
    return { user, asset };
  };

  const recalcCourseStats = async (courseId: string): Promise<void> => {
    const [lessonAgg, lessonCount] = await Promise.all([
      prisma.lesson.aggregate({ where: { courseId }, _sum: { durationSec: true } }),
      prisma.lesson.count({ where: { courseId } })
    ]);
    await prisma.course.update({
      where: { id: courseId },
      data: {
        lessonCount,
        totalDuration: lessonAgg._sum.durationSec ?? 0
      }
    });
  };

  // -------------------------------------------------------------- courses ---

  app.get("/api/instructor/courses", async (request) => {
    const user = await requireInstructor(request);
    const where = user.role === "ADMIN" ? {} : { instructorId: user.id };
    const items = await prisma.course.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        instructor: { select: { id: true, name: true, avatarUrl: true } },
        _count: { select: { lessons: true, chapters: true, enrollments: true, reviews: true } }
      }
    });
    return { items, total: items.length };
  });

  app.post("/api/instructor/courses", async (request) => {
    const user = await requireInstructor(request);
    const body = parseWith(CreateCourseSchema, request.body);

    const baseSlug = body.slug ?? slugifyCourseTitle(body.title);
    let slug = baseSlug;
    for (let attempt = 1; attempt < 20; attempt += 1) {
      const clash = await prisma.course.findUnique({ where: { slug }, select: { id: true } });
      if (!clash) break;
      slug = `${baseSlug}-${attempt}`;
    }

    const course = await prisma.course.create({
      data: {
        instructorId: user.id,
        title: body.title,
        slug,
        summary: body.summary,
        description: body.description,
        coverUrl: body.coverUrl ?? null,
        category: body.category,
        level: body.level,
        status: "DRAFT"
      }
    });
    return { course };
  });

  app.patch("/api/instructor/courses/:id", async (request) => {
    const { course } = await requireCourseOwner(request, (request.params as { id: string }).id);
    const body = parseWith(UpdateCourseSchema, request.body);

    if (body.slug && body.slug !== course.slug) {
      const clash = await prisma.course.findUnique({ where: { slug: body.slug }, select: { id: true } });
      if (clash && clash.id !== course.id) {
        throw AppError.conflict("slug 已被其他课程占用");
      }
    }

    if (body.status === "PUBLISHED") {
      const lessonCount = await prisma.lesson.count({ where: { courseId: course.id } });
      if (lessonCount < 1) {
        throw AppError.validation("发布前至少需要 1 个课时");
      }
      const lessons = await prisma.lesson.findMany({
        where: { courseId: course.id },
        select: { title: true, mediaAsset: { select: { status: true } } }
      });
      const notReady = lessons.filter((lesson) => lesson.mediaAsset && lesson.mediaAsset.status !== "READY");
      if (notReady.length > 0) {
        throw AppError.validation("存在未完成转码的课时媒体，无法发布", {
          notReadyLessons: notReady.map((lesson) => lesson.title)
        });
      }
    }

    const updated = await prisma.course.update({
      where: { id: course.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.slug !== undefined ? { slug: body.slug } : {}),
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.coverUrl !== undefined ? { coverUrl: body.coverUrl } : {}),
        ...(body.category !== undefined ? { category: body.category } : {}),
        ...(body.level !== undefined ? { level: body.level } : {}),
        ...(body.status !== undefined ? { status: body.status } : {})
      }
    });
    return { course: updated };
  });

  // ------------------------------------------------------------- chapters ---

  app.post("/api/instructor/courses/:id/chapters", async (request) => {
    const { course } = await requireCourseOwner(request, (request.params as { id: string }).id);
    const body = parseWith(CreateChapterSchema, request.body);

    const maxOrder = await prisma.chapter.aggregate({
      where: { courseId: course.id },
      _max: { sortOrder: true }
    });
    const chapter = await prisma.chapter.create({
      data: {
        courseId: course.id,
        title: body.title,
        sortOrder: body.sortOrder ?? (maxOrder._max.sortOrder ?? -1) + 1
      }
    });
    return { chapter };
  });

  app.patch("/api/instructor/chapters/:id", async (request) => {
    const { chapter } = await requireChapterOwner(request, (request.params as { id: string }).id);
    const body = parseWith(UpdateChapterSchema, request.body);
    const updated = await prisma.chapter.update({
      where: { id: chapter.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {})
      }
    });
    return { chapter: updated };
  });

  app.delete("/api/instructor/chapters/:id", async (request) => {
    const { chapter, course } = await requireChapterOwner(request, (request.params as { id: string }).id);
    await prisma.chapter.delete({ where: { id: chapter.id } });
    await recalcCourseStats(course.id);
    return { ok: true };
  });

  // -------------------------------------------------------------- lessons ---

  app.post("/api/instructor/chapters/:id/lessons", async (request) => {
    const { chapter, course } = await requireChapterOwner(request, (request.params as { id: string }).id);
    const body = parseWith(CreateLessonSchema, request.body);

    if (body.mediaAssetId) {
      const asset = await prisma.mediaAsset.findUnique({ where: { id: body.mediaAssetId }, select: { id: true } });
      if (!asset) throw AppError.notFound("绑定的媒体资源不存在");
    }

    const maxOrder = await prisma.lesson.aggregate({
      where: { chapterId: chapter.id },
      _max: { sortOrder: true }
    });
    const lesson = await prisma.lesson.create({
      data: {
        courseId: course.id,
        chapterId: chapter.id,
        title: body.title,
        description: body.description ?? "",
        mediaAssetId: body.mediaAssetId ?? null,
        isFreePreview: body.isFreePreview,
        sortOrder: body.sortOrder ?? (maxOrder._max.sortOrder ?? -1) + 1
      }
    });
    await recalcCourseStats(course.id);
    return { lesson };
  });

  app.patch("/api/instructor/lessons/:id", async (request) => {
    const { lesson, course } = await requireLessonOwner(request, (request.params as { id: string }).id);
    const body = parseWith(UpdateLessonSchema, request.body);

    if (body.mediaAssetId) {
      const asset = await prisma.mediaAsset.findUnique({ where: { id: body.mediaAssetId }, select: { id: true } });
      if (!asset) throw AppError.notFound("绑定的媒体资源不存在");
    }

    const updated = await prisma.lesson.update({
      where: { id: lesson.id },
      data: {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.mediaAssetId !== undefined ? { mediaAssetId: body.mediaAssetId } : {}),
        ...(body.isFreePreview !== undefined ? { isFreePreview: body.isFreePreview } : {}),
        ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {})
      }
    });
    await recalcCourseStats(course.id);
    return { lesson: updated };
  });

  app.delete("/api/instructor/lessons/:id", async (request) => {
    const { lesson, course } = await requireLessonOwner(request, (request.params as { id: string }).id);
    await prisma.lesson.delete({ where: { id: lesson.id } });
    await recalcCourseStats(course.id);
    return { ok: true };
  });

  // -------------------------------------------------------------- reorder ---

  app.put("/api/instructor/courses/:id/reorder", async (request) => {
    const { course } = await requireCourseOwner(request, (request.params as { id: string }).id);
    const body = parseWith(ReorderCourseSchema, request.body);

    const chapters = await prisma.chapter.findMany({
      where: { courseId: course.id },
      select: { id: true, lessons: { select: { id: true } } }
    });
    const chapterIds = new Set(chapters.map((c) => c.id));
    const lessonIds = new Set(chapters.flatMap((c) => c.lessons.map((l) => l.id)));

    for (const chapter of body.chapters) {
      if (!chapterIds.has(chapter.id)) {
        throw AppError.validation("章节不属于该课程", { chapterId: chapter.id });
      }
      for (const lesson of chapter.lessons) {
        if (!lessonIds.has(lesson.id)) {
          throw AppError.validation("课时不属于该课程", { lessonId: lesson.id });
        }
        if (lesson.chapterId !== undefined && !chapterIds.has(lesson.chapterId)) {
          throw AppError.validation("课时目标章节不属于该课程", { chapterId: lesson.chapterId });
        }
      }
    }

    await prisma.$transaction([
      ...body.chapters.map((chapter) =>
        prisma.chapter.update({ where: { id: chapter.id }, data: { sortOrder: chapter.sortOrder } })
      ),
      ...body.chapters.flatMap((chapter) =>
        chapter.lessons.map((lesson) =>
          prisma.lesson.update({
            where: { id: lesson.id },
            data: {
              sortOrder: lesson.sortOrder,
              ...(lesson.chapterId !== undefined ? { chapterId: lesson.chapterId } : {})
            }
          })
        )
      )
    ]);
    return { ok: true };
  });

  // ---------------------------------------------------------------- media ---

  app.get("/api/instructor/media", async (request) => {
    const user = await requireInstructor(request);
    const where = user.role === "ADMIN" ? {} : { uploaderId: user.id };
    const items = await prisma.mediaAsset.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: transcodeJobInclude
    });
    return { items, total: items.length };
  });

  app.post("/api/instructor/media/upload/init", async (request) => {
    const user = await requireInstructor(request);
    const body = parseWith(InitUploadSchema, request.body);

    const session = await prisma.uploadSession.create({
      data: {
        uploaderId: user.id,
        filename: body.filename,
        mimeType: body.mimeType,
        fileSize: BigInt(body.fileSize),
        totalChunks: body.totalChunks,
        uploadedChunks: []
      }
    });
    await mkdir(path.join(env.uploadsDir, session.id), { recursive: true });
    return { uploadId: session.id, chunkSize: DEFAULT_CHUNK_SIZE_BYTES };
  });

  app.put("/api/instructor/media/upload/:uploadId/chunk/:index", async (request, reply) => {
    const user = await requireInstructor(request);
    const { uploadId, index: rawIndex } = request.params as { uploadId: string; index: string };
    const index = Number.parseInt(rawIndex, 10);
    if (!Number.isInteger(index) || index < 0) {
      throw AppError.validation("分片序号不合法");
    }

    const session = await prisma.uploadSession.findUnique({ where: { id: uploadId } });
    if (!session) throw AppError.notFound("上传会话不存在");
    if (session.uploaderId !== user.id) throw AppError.forbidden("只能操作自己的上传会话");
    if (session.completed) throw AppError.conflict("上传会话已完成");
    if (index >= session.totalChunks) throw AppError.validation("分片序号超出范围");

    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw AppError.validation("分片内容必须为非空二进制数据");
    }

    const chunkDir = path.join(env.uploadsDir, session.id);
    await mkdir(chunkDir, { recursive: true });
    await writeFile(path.join(chunkDir, String(index)), body);

    const uploaded = Array.isArray(session.uploadedChunks)
      ? ([...new Set([...(session.uploadedChunks as number[]), index])].sort((a, b) => a - b))
      : [index];
    await prisma.uploadSession.update({
      where: { id: session.id },
      data: { uploadedChunks: uploaded }
    });

    return reply.send({ ok: true, uploadId: session.id, receivedChunks: uploaded.length, totalChunks: session.totalChunks });
  });

  app.post("/api/instructor/media/upload/:uploadId/complete", async (request) => {
    const user = await requireInstructor(request);
    const { uploadId } = request.params as { uploadId: string };

    const session = await prisma.uploadSession.findUnique({ where: { id: uploadId } });
    if (!session) throw AppError.notFound("上传会话不存在");
    if (session.uploaderId !== user.id) throw AppError.forbidden("只能操作自己的上传会话");
    if (session.completed) throw AppError.conflict("上传会话已完成，请勿重复提交");

    const uploaded = Array.isArray(session.uploadedChunks) ? (session.uploadedChunks as number[]) : [];
    const missing: number[] = [];
    for (let i = 0; i < session.totalChunks; i += 1) {
      if (!uploaded.includes(i)) missing.push(i);
    }
    if (missing.length > 0) {
      throw AppError.conflict("仍有分片未上传完成", { missingChunks: missing });
    }

    const chunkDir = path.join(env.uploadsDir, session.id);
    const mediaAssetId = randomUUID();
    const rawStorageKey = `raw/${mediaAssetId}/${sanitizeFilename(session.filename)}`;

    // Merge chunks into one temp file, then hand it to the storage driver.
    const tempDir = await mkdtemp(path.join(os.tmpdir(), "cp-merge-"));
    const mergedPath = path.join(tempDir, "merged.bin");
    try {
      const out = createWriteStream(mergedPath);
      for (let i = 0; i < session.totalChunks; i += 1) {
        const chunkPath = path.join(chunkDir, String(i));
        await stat(chunkPath); // throws if missing
        await pipeline(createReadStream(chunkPath), out, { end: false });
      }
      await new Promise<void>((resolve, reject) => {
        out.end((error?: Error | null) => (error ? reject(error) : resolve()));
      });
      await storage.writeObjectFromFile(rawStorageKey, mergedPath);
    } finally {
      await rm(tempDir, { recursive: true, force: true });
      await rm(chunkDir, { recursive: true, force: true }).catch(() => undefined);
    }

    const [mediaAsset] = await prisma.$transaction([
      prisma.mediaAsset.create({
        data: {
          id: mediaAssetId,
          uploaderId: user.id,
          originalFilename: session.filename,
          rawStorageKey,
          hlsMasterKey: null,
          resolutions: [],
          status: "PENDING"
        }
      }),
      prisma.transcodeJob.create({
        data: { mediaAssetId, status: "PENDING" }
      }),
      prisma.uploadSession.update({ where: { id: session.id }, data: { completed: true } })
    ]);
    const transcodeJob = await prisma.transcodeJob.findFirst({
      where: { mediaAssetId },
      orderBy: { createdAt: "desc" }
    });

    const payload: HlsTranscodeJobPayload = {
      mediaAssetId,
      transcodeJobId: transcodeJob!.id,
      rawStorageKey
    };
    const queued = await enqueueHlsTranscode(env, payload);
    if (queued) {
      await prisma.mediaAsset.update({ where: { id: mediaAssetId }, data: { status: "PENDING" } });
    }

    return { mediaAsset, transcodeJob, queued, jobName: HLS_JOB_NAME, queueName: "hls-transcode" };
  });

  app.get("/api/instructor/media/:id/status", async (request) => {
    const { asset } = await requireMediaOwner(request, (request.params as { id: string }).id);
    const transcodeJob = asset.transcodeJobs[0] ?? null;
    return {
      mediaAsset: {
        id: asset.id,
        originalFilename: asset.originalFilename,
        status: asset.status,
        durationSec: asset.durationSec,
        width: asset.width,
        height: asset.height,
        resolutions: asset.resolutions,
        hlsMasterKey: asset.hlsMasterKey,
        createdAt: asset.createdAt
      },
      transcodeJob: transcodeJob
        ? {
            id: transcodeJob.id,
            status: transcodeJob.status,
            progressPct: transcodeJob.progressPct,
            errorMessage: transcodeJob.errorMessage,
            startedAt: transcodeJob.startedAt,
            finishedAt: transcodeJob.finishedAt
          }
        : null
    };
  });

  app.post("/api/instructor/media/:id/retry", async (request) => {
    const { asset } = await requireMediaOwner(request, (request.params as { id: string }).id);
    const latestJob = asset.transcodeJobs[0];
    if (latestJob && latestJob.status !== "FAILED") {
      throw AppError.conflict("只有失败的转码任务可以重试", { currentStatus: latestJob.status });
    }

    const [newJob] = await prisma.$transaction([
      prisma.transcodeJob.create({ data: { mediaAssetId: asset.id, status: "PENDING" } }),
      prisma.mediaAsset.update({ where: { id: asset.id }, data: { status: "PENDING" } })
    ]);

    const payload: HlsTranscodeJobPayload = {
      mediaAssetId: asset.id,
      transcodeJobId: newJob.id,
      rawStorageKey: asset.rawStorageKey
    };
    const queued = await enqueueHlsTranscode(env, payload);
    return { transcodeJob: newJob, queued };
  });
}
