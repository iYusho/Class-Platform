import type { FastifyInstance } from "fastify";
import {
  CreateAnswerSchema,
  CreateNoteSchema,
  CreateQuestionSchema,
  CreateReviewSchema,
  UpdateNoteSchema
} from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import type { ApiEnv } from "../env.js";
import { getOptionalUser, requireEnrollment, requireUser } from "../lib/request-auth.js";
import { hasCourseAccess } from "../lib/request-auth.js";

export async function communityRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;

  const getLessonOrThrow = async (lessonId: string) => {
    const lesson = await prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { course: { select: { id: true, instructorId: true } } }
    });
    if (!lesson) throw AppError.notFound("课时不存在");
    return lesson;
  };

  // ---------------------------------------------------------------- notes ---

  app.get("/api/lessons/:id/notes", async (request) => {
    const { id } = request.params as { id: string };
    const lesson = await getLessonOrThrow(id);
    const scope = (request.query as { scope?: string }).scope ?? "all";

    const user = await getOptionalUser(request, prisma, env);
    const enrolled = user ? await hasCourseAccess(prisma, user, lesson.courseId) : false;

    // Public (anonymous) visitors may only read public notes of free-preview lessons.
    if (!user && !lesson.isFreePreview) {
      throw AppError.unauthorized("登录后才能查看该课时笔记");
    }

    const publicWhere = { lessonId: lesson.id, isPublic: true };
    const mineWhere = { lessonId: lesson.id, userId: user!.id };

    if (scope === "public") {
      const items = await prisma.note.findMany({
        where: publicWhere,
        orderBy: { timestampSec: "asc" },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } }
      });
      return { items, total: items.length, scope };
    }
    if (scope === "mine") {
      if (!user) throw AppError.unauthorized("登录后才能查看个人笔记");
      const items = await prisma.note.findMany({
        where: mineWhere,
        orderBy: { timestampSec: "asc" }
      });
      return { items, total: items.length, scope };
    }

    const [mine, publicNotes] = await Promise.all([
      user
        ? prisma.note.findMany({ where: mineWhere, orderBy: { timestampSec: "asc" } })
        : Promise.resolve([]),
      prisma.note.findMany({
        where: publicWhere,
        orderBy: { timestampSec: "asc" },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } }
      })
    ]);
    return {
      items: [
        ...mine.map((note) => ({ ...note, isMine: true })),
        ...publicNotes.map((note) => ({ ...note, isMine: user !== null && note.userId === user.id }))
      ],
      total: mine.length + publicNotes.length,
      scope: "all"
    };
  });

  app.post("/api/lessons/:id/notes", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id } = request.params as { id: string };
    const lesson = await getLessonOrThrow(id);
    await requireEnrollment(prisma, user.id, lesson.courseId);
    const body = parseWith(CreateNoteSchema, request.body);

    const note = await prisma.note.create({
      data: {
        userId: user.id,
        courseId: lesson.courseId,
        lessonId: lesson.id,
        timestampSec: body.timestampSec,
        content: body.content,
        isPublic: body.isPublic
      }
    });
    return { note };
  });

  const requireOwnNote = async (request: { headers: Record<string, unknown>; cookies: Record<string, string | undefined> }, noteId: string) => {
    const user = await requireUser(request, prisma, env);
    const note = await prisma.note.findUnique({ where: { id: noteId } });
    if (!note) throw AppError.notFound("笔记不存在");
    if (note.userId !== user.id) throw AppError.forbidden("只能编辑或删除自己的笔记");
    return { user, note };
  };

  app.patch("/api/notes/:id", async (request) => {
    const { note } = await requireOwnNote(request, (request.params as { id: string }).id);
    const body = parseWith(UpdateNoteSchema, request.body);
    const updated = await prisma.note.update({
      where: { id: note.id },
      data: {
        ...(body.content !== undefined ? { content: body.content } : {}),
        ...(body.timestampSec !== undefined ? { timestampSec: body.timestampSec } : {}),
        ...(body.isPublic !== undefined ? { isPublic: body.isPublic } : {})
      }
    });
    return { note: updated };
  });

  app.delete("/api/notes/:id", async (request) => {
    const { note } = await requireOwnNote(request, (request.params as { id: string }).id);
    await prisma.note.delete({ where: { id: note.id } });
    return { ok: true };
  });

  // ------------------------------------------------------------- questions ---

  app.get("/api/lessons/:id/questions", async (request) => {
    const { id } = request.params as { id: string };
    const lesson = await getLessonOrThrow(id);

    const questions = await prisma.question.findMany({
      where: { lessonId: lesson.id },
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { id: true, name: true, avatarUrl: true } },
        answers: {
          orderBy: { createdAt: "asc" },
          include: { user: { select: { id: true, name: true, avatarUrl: true } } }
        }
      }
    });
    return { items: questions, total: questions.length };
  });

  app.post("/api/lessons/:id/questions", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id } = request.params as { id: string };
    const lesson = await getLessonOrThrow(id);
    await requireEnrollment(prisma, user.id, lesson.courseId);
    const body = parseWith(CreateQuestionSchema, request.body);

    const question = await prisma.question.create({
      data: {
        userId: user.id,
        courseId: lesson.courseId,
        lessonId: lesson.id,
        title: body.title,
        content: body.content,
        timestampSec: body.timestampSec ?? null
      },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    });
    return { question };
  });

  app.post("/api/questions/:id/answers", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id } = request.params as { id: string };
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) throw AppError.notFound("问题不存在");
    const course = await prisma.course.findUnique({
      where: { id: question.courseId },
      select: { id: true, instructorId: true }
    });
    if (!course) throw AppError.notFound("课程不存在");

    // Course instructor / ADMIN / enrolled learners may answer.
    const canAnswer =
      user.role === "ADMIN" ||
      course.instructorId === user.id ||
      (await prisma.enrollment.findUnique({
        where: { userId_courseId: { userId: user.id, courseId: question.courseId } },
        select: { id: true }
      })) !== null;
    if (!canAnswer) {
      throw AppError.forbidden("仅课程讲师、管理员或已选课学员可以回答");
    }

    const body = parseWith(CreateAnswerSchema, request.body);
    const answer = await prisma.answer.create({
      data: { questionId: question.id, userId: user.id, content: body.content },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    });
    return { answer };
  });

  app.patch("/api/questions/:id/answers/:answerId/accept", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id, answerId } = request.params as { id: string; answerId: string };
    const question = await prisma.question.findUnique({ where: { id } });
    if (!question) throw AppError.notFound("问题不存在");
    const course = await prisma.course.findUnique({
      where: { id: question.courseId },
      select: { id: true, instructorId: true }
    });
    if (!course) throw AppError.notFound("课程不存在");

    const canAccept =
      question.userId === user.id ||
      course.instructorId === user.id ||
      user.role === "ADMIN";
    if (!canAccept) {
      throw AppError.forbidden("仅提问者、课程讲师或管理员可以采纳答案");
    }

    const answer = await prisma.answer.findUnique({ where: { id: answerId } });
    if (!answer || answer.questionId !== question.id) {
      throw AppError.notFound("答案不存在");
    }

    await prisma.$transaction([
      prisma.answer.updateMany({ where: { questionId: question.id }, data: { isAccepted: false } }),
      prisma.answer.update({ where: { id: answer.id }, data: { isAccepted: true } }),
      prisma.question.update({ where: { id: question.id }, data: { isResolved: true } })
    ]);

    const updated = await prisma.answer.findUnique({
      where: { id: answer.id },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    });
    return { answer: updated };
  });

  // --------------------------------------------------------------- reviews ---

  app.get("/api/courses/:id/reviews", async (request) => {
    const { id } = request.params as { id: string };
    const course = await prisma.course.findUnique({ where: { id }, select: { id: true } });
    if (!course) throw AppError.notFound("课程不存在");

    const items = await prisma.courseReview.findMany({
      where: { courseId: course.id },
      orderBy: { createdAt: "desc" },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    });
    return { items, total: items.length };
  });

  app.post("/api/courses/:id/reviews", async (request) => {
    const user = await requireUser(request, prisma, env);
    const { id } = request.params as { id: string };
    const course = await prisma.course.findUnique({ where: { id }, select: { id: true } });
    if (!course) throw AppError.notFound("课程不存在");
    await requireEnrollment(prisma, user.id, course.id);
    const body = parseWith(CreateReviewSchema, request.body);

    await prisma.courseReview.upsert({
      where: { userId_courseId: { userId: user.id, courseId: course.id } },
      update: { rating: body.rating, comment: body.comment },
      create: {
        userId: user.id,
        courseId: course.id,
        rating: body.rating,
        comment: body.comment
      }
    });

    // Auto-recompute the course rating summary.
    const aggregate = await prisma.courseReview.aggregate({
      where: { courseId: course.id },
      _avg: { rating: true },
      _count: { id: true }
    });
    const reviewCount = aggregate._count.id;
    const ratingAvg =
      aggregate._avg.rating === null ? 0 : Math.round(aggregate._avg.rating * 100) / 100;
    await prisma.course.update({
      where: { id: course.id },
      data: { ratingAvg, reviewCount }
    });

    const review = await prisma.courseReview.findUnique({
      where: { userId_courseId: { userId: user.id, courseId: course.id } },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } }
    });
    return { review };
  });
}
