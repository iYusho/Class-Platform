import { z } from "zod";

export const USER_ROLES = ["STUDENT", "INSTRUCTOR", "ADMIN"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const COURSE_LEVELS = ["BEGINNER", "INTERMEDIATE", "ADVANCED"] as const;
export type CourseLevel = (typeof COURSE_LEVELS)[number];

export const COURSE_STATUSES = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];

export const MEDIA_STATUSES = ["UPLOADING", "PENDING", "PROCESSING", "READY", "FAILED"] as const;
export type MediaStatus = (typeof MEDIA_STATUSES)[number];

export const TRANSCODE_JOB_STATUSES = ["PENDING", "PROCESSING", "READY", "FAILED"] as const;
export type TranscodeJobStatus = (typeof TRANSCODE_JOB_STATUSES)[number];

export const HLS_QUEUE_NAME = "hls-transcode";
export const HLS_JOB_NAME = "transcode-hls";
export const DEFAULT_CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // 5 MiB

export interface HlsTranscodeJobPayload {
  mediaAssetId: string;
  transcodeJobId: string;
  rawStorageKey: string;
}

export interface HlsRenditionSpec {
  name: "1080p" | "720p" | "480p" | "360p";
  height: number;
  videoBitrateKbps: number;
  maxrateKbps: number;
  bufsizeKbps: number;
  audioBitrateKbps: number;
}

export const HLS_RENDITION_LADDER: readonly HlsRenditionSpec[] = [
  { name: "1080p", height: 1080, videoBitrateKbps: 5000, maxrateKbps: 5350, bufsizeKbps: 7500, audioBitrateKbps: 192 },
  { name: "720p", height: 720, videoBitrateKbps: 2800, maxrateKbps: 2996, bufsizeKbps: 4200, audioBitrateKbps: 128 },
  { name: "480p", height: 480, videoBitrateKbps: 1200, maxrateKbps: 1284, bufsizeKbps: 1800, audioBitrateKbps: 128 },
  { name: "360p", height: 360, videoBitrateKbps: 700, maxrateKbps: 750, bufsizeKbps: 1050, audioBitrateKbps: 96 }
];

export const ErrorCode = {
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  CONFLICT: "CONFLICT",
  MEDIA_NOT_READY: "MEDIA_NOT_READY",
  IAM_UNAVAILABLE: "IAM_UNAVAILABLE",
  INTERNAL_ERROR: "INTERNAL_ERROR"
} as const;

export const MockLoginSchema = z.object({
  preset: z.enum(["student", "instructor", "admin", "postgrad_no_avatar", "visitor_empty"]).optional(),
  personId: z.string().uuid().optional(),
  sub: z.string().min(1).optional(),
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().nullable().optional(),
  oucId: z.string().max(64).nullable().optional(),
  oucUserType: z.string().max(32).nullable().optional(),
  personTypes: z.array(z.string()).optional(),
  avatarUrl: z.string().url().nullable().optional(),
  role: z.enum(USER_ROLES).optional()
});

export const UpdateUserRoleSchema = z.object({
  role: z.enum(USER_ROLES)
});

export const PreauthorizeInstructorSchema = z.object({
  personId: z.string().uuid(),
  name: z.string().min(1).max(100),
  email: z.string().email().nullable().optional(),
  oucId: z.string().max(64).nullable().optional(),
  oucUserType: z.string().max(32).nullable().optional(),
  personTypes: z.array(z.string()).optional()
});

export const CourseQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(64).optional(),
  level: z.enum(COURSE_LEVELS).optional(),
  sort: z.enum(["latest", "popular", "rating"]).default("latest"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(12)
});

export const CreateCourseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(120)
    .regex(/^[a-z0-9-]+$/, "slug 仅支持小写字母、数字和连字符")
    .optional(),
  summary: z.string().trim().min(1).max(500),
  description: z.string().trim().max(20000).default(""),
  coverUrl: z.string().trim().max(500).nullable().optional(),
  category: z.string().trim().min(1).max(64).default("计算机基础"),
  level: z.enum(COURSE_LEVELS).default("BEGINNER")
});

export const UpdateCourseSchema = CreateCourseSchema.partial().extend({
  status: z.enum(COURSE_STATUSES).optional()
});

export const CreateChapterSchema = z.object({
  title: z.string().trim().min(1).max(160),
  sortOrder: z.number().int().min(0).optional()
});

export const UpdateChapterSchema = CreateChapterSchema.partial();

export const CreateLessonSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(5000).optional(),
  mediaAssetId: z.string().uuid().nullable().optional(),
  isFreePreview: z.boolean().default(false),
  sortOrder: z.number().int().min(0).optional()
});

export const UpdateLessonSchema = CreateLessonSchema.partial();

export const ReorderCourseSchema = z.object({
  chapters: z.array(
    z.object({
      id: z.string().uuid(),
      sortOrder: z.number().int().min(0),
      lessons: z.array(
        z.object({
          id: z.string().uuid(),
          chapterId: z.string().uuid().optional(),
          sortOrder: z.number().int().min(0)
        })
      )
    })
  )
});

export const InitUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().min(1).max(128).default("video/mp4"),
  fileSize: z.number().int().positive().max(10 * 1024 * 1024 * 1024),
  totalChunks: z.number().int().min(1).max(10000)
});

export const ReportProgressSchema = z.object({
  positionSec: z.number().min(0),
  durationSec: z.number().min(0).optional()
});

export const CreateNoteSchema = z.object({
  timestampSec: z.number().int().min(0),
  content: z.string().trim().min(1).max(10000),
  isPublic: z.boolean().default(false)
});

export const UpdateNoteSchema = CreateNoteSchema.partial();

export const CreateQuestionSchema = z.object({
  title: z.string().trim().min(2).max(200),
  content: z.string().trim().min(1).max(10000),
  timestampSec: z.number().int().min(0).nullable().optional()
});

export const CreateAnswerSchema = z.object({
  content: z.string().trim().min(1).max(10000)
});

export const CreateReviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().min(1).max(2000)
});

export function isLessonCompletionReached(positionSec: number, durationSec: number): boolean {
  if (durationSec <= 0) return false;
  return positionSec / durationSec >= 0.9 || durationSec - positionSec <= 10;
}

export function computeCourseProgressPct(completedLessons: number, totalLessons: number): number {
  if (totalLessons <= 0) return 0;
  return Math.min(100, Math.round((completedLessons / totalLessons) * 100));
}
