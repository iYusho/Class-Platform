import type { PrismaClient, User } from "@class-platform/db";
import { AppError, parseWith } from "./errors.js";
import type { ApiEnv } from "../env.js";
import {
  SESSION_COOKIE_NAME,
  ensureAuthenticated,
  ensureRole,
  extractSessionToken,
  signSessionToken,
  verifySessionToken
} from "./session.js";

export { ensureAuthenticated, ensureRole, parseWith, AppError, SESSION_COOKIE_NAME };

type RequestLike = {
  headers: Record<string, unknown>;
  cookies: Record<string, string | undefined>;
};

/**
 * Verify the session on a request and load the fresh user row from the DB.
 * The role always comes from the database, never from the stale session
 * payload, so role changes made by an ADMIN take effect immediately.
 */
export async function requireUser(request: RequestLike, prisma: PrismaClient, env: ApiEnv): Promise<User> {
  const token = extractSessionToken(request.headers as { authorization?: string }, request.cookies);
  if (!token) {
    throw AppError.unauthorized("请先登录后再访问该资源");
  }
  const session = verifySessionToken(token, env.sessionSecret);
  if (!session) {
    throw AppError.unauthorized("登录状态已失效，请重新登录");
  }
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) {
    throw AppError.unauthorized("账号不存在或已被删除，请重新登录");
  }
  return user;
}

/** Same as requireUser but returns `null` for anonymous visitors. */
export async function getOptionalUser(request: RequestLike, prisma: PrismaClient, env: ApiEnv): Promise<User | null> {
  try {
    return await requireUser(request, prisma, env);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 401) return null;
    throw error;
  }
}

/** Issue a session token and set the HttpOnly `cp_session` cookie. */
export function startSession(
  reply: { setCookie(name: string, value: string, options: Record<string, unknown>): unknown },
  env: ApiEnv,
  user: { id: string; role: string }
): string {
  const token = signSessionToken({ userId: user.id, role: user.role }, env.sessionSecret, env.sessionTtlSeconds);
  reply.setCookie(SESSION_COOKIE_NAME, token, {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure: env.nodeEnv === "production",
    maxAge: env.sessionTtlSeconds
  });
  return token;
}

export function clearSession(reply: { clearCookie(name: string, options?: Record<string, unknown>): unknown }): void {
  reply.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}

/**
 * Play/enroll access: enrolled learner, the course instructor, or ADMIN.
 * Free-preview handling is done separately per lesson.
 */
export async function hasCourseAccess(
  prisma: PrismaClient,
  user: { id: string; role: string },
  courseId: string
): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  const course = await prisma.course.findUnique({ where: { id: courseId }, select: { instructorId: true } });
  if (course && course.instructorId === user.id) return true;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId: user.id, courseId } },
    select: { id: true }
  });
  return enrollment !== null;
}

/** Strict "must be enrolled" check for write endpoints (notes / questions / reviews / progress). */
export async function requireEnrollment(
  prisma: PrismaClient,
  userId: string,
  courseId: string
): Promise<{ id: string }> {
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_courseId: { userId, courseId } },
    select: { id: true }
  });
  if (!enrollment) {
    throw AppError.forbidden("请先加入该课程");
  }
  return enrollment;
}
