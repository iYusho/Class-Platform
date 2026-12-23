import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import fastifyCookie from "@fastify/cookie";
import fastifyCors from "@fastify/cors";
import { ZodError } from "zod";
import { ErrorCode } from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import type { ApiEnv } from "./env.js";
import { AppError, isZodError } from "./lib/errors.js";
import { authRoutes } from "./routes/auth.js";
import { adminRoutes } from "./routes/admin.js";
import { courseRoutes } from "./routes/courses.js";
import { playbackRoutes } from "./routes/playback.js";
import { communityRoutes } from "./routes/community.js";
import { instructorRoutes } from "./routes/instructor.js";

export interface BuildAppOptions {
  env: ApiEnv;
  prisma: PrismaClient;
}

const HTTP_STATUS_TO_ERROR_CODE: Record<number, string> = {
  400: ErrorCode.VALIDATION_ERROR,
  401: ErrorCode.UNAUTHORIZED,
  403: ErrorCode.FORBIDDEN,
  404: ErrorCode.NOT_FOUND,
  409: ErrorCode.CONFLICT,
  415: ErrorCode.VALIDATION_ERROR,
  422: ErrorCode.VALIDATION_ERROR,
  503: ErrorCode.IAM_UNAVAILABLE
};

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const { env, prisma } = options;

  const app = Fastify({
    logger: env.nodeEnv === "development" ? { level: "info" } : false,
    // chunked uploads arrive as raw octet-stream bodies (5 MiB chunks by default)
    bodyLimit: 32 * 1024 * 1024
  });

  app.register(fastifyCookie);
  app.register(fastifyCors, {
    origin: env.corsOrigin === "*" ? true : env.corsOrigin.split(",").map((o) => o.trim()),
    credentials: true,
    exposedHeaders: ["content-length"]
  });

  // application/octet-stream -> Buffer (upload chunks)
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer" },
    (_request, body, done) => {
      done(null, body);
    }
  );
  // navigator.sendBeacon often sends JSON as text/plain -> try to parse it
  app.addContentTypeParser("text/plain", { parseAs: "string" }, (_request, body, done) => {
    const raw = body as string;
    if (typeof raw !== "string" || raw.trim().length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch {
      done(null, { raw });
    }
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details }
      });
      return;
    }
    if (isZodError(error)) {
      reply.code(422).send({
        error: {
          code: ErrorCode.VALIDATION_ERROR,
          message: "请求参数不合法",
          details: { issues: error.issues }
        }
      });
      return;
    }
    const statusCode = typeof (error as { statusCode?: number }).statusCode === "number"
      ? ((error as { statusCode: number }).statusCode)
      : 500;
    if (statusCode < 500) {
      reply.code(statusCode).send({
        error: {
          code: HTTP_STATUS_TO_ERROR_CODE[statusCode] ?? ErrorCode.VALIDATION_ERROR,
          message: (error as Error).message,
          details: {}
        }
      });
      return;
    }
    request.log.error(error as Error);
    reply.code(500).send({
      error: {
        code: ErrorCode.INTERNAL_ERROR,
        message: "服务器内部错误",
        details: {}
      }
    });
  });

  app.setNotFoundHandler((_request, reply: FastifyReply) => {
    reply.code(404).send({
      error: { code: ErrorCode.NOT_FOUND, message: "接口不存在", details: {} }
    });
  });

  app.get("/health", async () => {
    return {
      ok: true,
      authMode: env.authMode,
      storageDriver: env.storageDriver,
      uptimeSec: Math.floor(process.uptime()),
      timestamp: new Date().toISOString()
    };
  });

  const routes = { env, prisma };
  app.register(authRoutes, routes);
  app.register(adminRoutes, routes);
  app.register(courseRoutes, routes);
  app.register(playbackRoutes, routes);
  app.register(communityRoutes, routes);
  app.register(instructorRoutes, routes);

  return app;
}

export { ZodError };
