import type { FastifyInstance } from "fastify";
import { CourseQuerySchema } from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import type { ApiEnv } from "../env.js";
import { getOptionalUser, requireUser } from "../lib/request-auth.js";

const courseCardSelect = {
  id: true,
  title: true,
  slug: true,
  summary: true,
  coverUrl: true,
  category: true,
  level: true,
  ratingAvg: true,
  reviewCount: true,
  enrollmentCount: true,
  lessonCount: true,
  totalDuration: true,
  createdAt: true,
  instructor: { select: { id: true, name: true, avatarUrl: true } }
} as const;

/** Accept a UUID id or a slug in `:id` params for convenience. */
export async function findCourseByIdOrSlug(prisma: PrismaClient, idOrSlug: string) {
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
  return prisma.course.findUnique({
    where: isUuid ? { id: idOrSlug } : { slug: idOrSlug },
    include: { instructor: { select: { id: true, name: true, avatarUrl: true } } }
  });
}

export async function listOrderedLessons(
  prisma: PrismaClient,
  courseId: string
): Promise<Array<{ id: string; chapterId: string; title: string; sortOrder: number; durationSec: number; isFreePreview: boolean; mediaAssetId: string | null }>> {
  const chapters = await prisma.chapter.findMany({
    where: { courseId },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true }
  });
  if (chapters.length === 0) return [];
  const lessons = await prisma.lesson.findMany({
    where: { courseId, chapterId: { in: chapters.map((c) => c.id) } },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      chapterId: true,
      title: true,
      sortOrder: true,
      durationSec: true,
      isFreePreview: true,
      mediaAssetId: true
    }
  });
  const order = new Map(chapters.map((c, index) => [c.id, index]));
  return lessons.sort((a, b) => {
    const chapterDiff = (order.get(a.chapterId) ?? 0) - (order.get(b.chapterId) ?? 0);
    if (chapterDiff !== 0) return chapterDiff;
    return a.sortOrder - b.sortOrder;
  });
}

export async function courseRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;

  app.get("/api/courses", async (request) => {
    const query = parseWith(CourseQuerySchema, request.query);

    const where = {
      status: "PUBLISHED" as const,
      ...(query.category ? { category: query.category } : {}),
      ...(query.level ? { level: query.level } : {}),
      ...(query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: "insensitive" as const } },
              { summary: { contains: query.q, mode: "insensitive" as const } }
            ]
          }
        : {})
    };
    const orderBy =
      query.sort === "popular"
        ? [{ enrollmentCount: "desc" as const }, { createdAt: "desc" as const }]
        : query.sort === "rating"
          ? [{ ratingAvg: "desc" as const }, { reviewCount: "desc" as const }]
          : [{ createdAt: "desc" as const }];

    const [items, total] = await Promise.all([
      prisma.course.findMany({
        where,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: courseCardSelect
      }),
      prisma.course.count({ where })
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  });

  app.get("/api/courses/:slug", async (request) => {
    const { slug } = request.params as { slug: string };
    const course = await findCourseByIdOrSlug(prisma, slug);
    const user = await getOptionalUser(request, prisma, env);
    const isOwnerOrAdmin =
      user !== null && (user.role === "ADMIN" || course?.instructorId === user.id);

    if (!course || (course.status !== "PUBLISHED" && !isOwnerOrAdmin)) {
      throw AppError.notFound("课程不存在或未发布");
    }

    const enrollment = user
      ? await prisma.enrollment.findUnique({
          where: { userId_courseId: { userId: user.id, courseId: course.id } }
        })
      : null;

    const chapters = await prisma.chapter.findMany({
      where: { courseId: course.id },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        title: true,
        sortOrder: true,
        lessons: {
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            title: true,
            description: true,
            durationSec: true,
            sortOrder: true,
            isFreePreview: true,
            mediaAssetId: true
          }
        }
      }
    });

    const completedCount = user
      ? await prisma.lessonProgress.count({
          where: { userId: user.id, courseId: course.id, isCompleted: true }
        })
      : 0;

    const reviews = await prisma.courseReview.findMany({
      where: { courseId: course.id },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        user: { select: { id: true, name: true, avatarUrl: true } }
      }
    });

    return {
      course: {
        id: course.id,
        title: course.title,
        slug: course.slug,
        summary: course.summary,
        description: course.description,
        coverUrl: course.coverUrl,
        category: course.category,
        level: course.level,
        status: course.status,
        ratingAvg: course.ratingAvg,
        reviewCount: course.reviewCount,
        enrollmentCount: course.enrollmentCount,
        lessonCount: course.lessonCount,
        totalDuration: course.totalDuration,
        createdAt: course.createdAt,
        instructor: course.instructor
      },
      chapters,
      reviews,
      enrolled: enrollment !== null,
      enrollment: enrollment
        ? { id: enrollment.id, progressPct: enrollment.progressPct, lastStudiedAt: enrollment.lastStudiedAt }
        : null,
      completedLessonCount: completedCount
    };
  });

  app.post("/api/courses/:id/enroll", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id } = request.params as { id: string };
    const course = await findCourseByIdOrSlug(prisma, id);
    if (!course || course.status !== "PUBLISHED") {
      throw AppError.notFound("课程不存在或未发布");
    }

    const existing = await prisma.enrollment.findUnique({
      where: { userId_courseId: { userId: user.id, courseId: course.id } }
    });
    if (existing) {
      return { enrollment: existing }; // idempotent
    }

    const [enrollment] = await prisma.$transaction([
      prisma.enrollment.create({
        data: { userId: user.id, courseId: course.id }
      }),
      prisma.course.update({
        where: { id: course.id },
        data: { enrollmentCount: { increment: 1 } }
      })
    ]);
    return { enrollment };
  });

  app.get("/api/me/enrollments", async (request) => {
    const user = await requireUser(request, prisma, env);

    const enrollments = await prisma.enrollment.findMany({
      where: { userId: user.id },
      orderBy: [{ lastStudiedAt: "desc" }, { enrolledAt: "desc" }],
      include: {
        course: {
          select: {
            id: true,
            title: true,
            slug: true,
            summary: true,
            coverUrl: true,
            category: true,
            level: true,
            lessonCount: true,
            instructor: { select: { id: true, name: true, avatarUrl: true } }
          }
        }
      }
    });

    const items = await Promise.all(
      enrollments.map(async (enrollment) => {
        const lastProgress = enrollment.lastLessonId
          ? await prisma.lessonProgress.findUnique({
              where: { userId_lessonId: { userId: user.id, lessonId: enrollment.lastLessonId } }
            })
          : null;
        const lastLesson = enrollment.lastLessonId
          ? await prisma.lesson.findUnique({
              where: { id: enrollment.lastLessonId },
              select: { id: true, title: true, durationSec: true }
            })
          : null;
        return {
          course: enrollment.course,
          progressPct: enrollment.progressPct,
          enrolledAt: enrollment.enrolledAt,
          lastStudiedAt: enrollment.lastStudiedAt,
          lastLesson,
          lastPositionSec: lastProgress?.lastPositionSec ?? 0,
          isLastLessonCompleted: lastProgress?.isCompleted ?? false
        };
      })
    );

    return { items, total: items.length, page: 1, pageSize: Math.max(items.length, 1) };
  });
}
