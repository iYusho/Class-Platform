import { ErrorCode } from "@class-platform/shared";
import { ZodError, type ZodTypeAny, type z } from "zod";

/**
 * Application error carrying the unified `{ error: { code, message, details } }`
 * envelope described in docs/api-contract.md.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(statusCode: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static unauthorized(message = "需要登录", details: Record<string, unknown> = {}): AppError {
    return new AppError(401, ErrorCode.UNAUTHORIZED, message, details);
  }

  static forbidden(message = "没有访问权限", details: Record<string, unknown> = {}): AppError {
    return new AppError(403, ErrorCode.FORBIDDEN, message, details);
  }

  static notFound(message = "资源不存在", details: Record<string, unknown> = {}): AppError {
    return new AppError(404, ErrorCode.NOT_FOUND, message, details);
  }

  static validation(message = "请求参数不合法", details: Record<string, unknown> = {}): AppError {
    return new AppError(422, ErrorCode.VALIDATION_ERROR, message, details);
  }

  static conflict(message = "资源状态冲突", details: Record<string, unknown> = {}): AppError {
    return new AppError(409, ErrorCode.CONFLICT, message, details);
  }

  static mediaNotReady(message = "媒体尚未完成转码，暂不可播放", details: Record<string, unknown> = {}): AppError {
    return new AppError(409, ErrorCode.MEDIA_NOT_READY, message, details);
  }

  static iamUnavailable(message = "ITStudio IAM 服务暂不可用", details: Record<string, unknown> = {}): AppError {
    return new AppError(503, ErrorCode.IAM_UNAVAILABLE, message, details);
  }
}

/** Validate input with a zod schema and throw a unified VALIDATION_ERROR on failure. */
export function parseWith<S extends ZodTypeAny>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw AppError.validation("请求参数不合法", {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message
      }))
    });
  }
  return result.data;
}

export function isZodError(error: unknown): error is ZodError {
  return error instanceof ZodError;
}
