import type { CourseLevel, CourseStatus, MediaStatus, TranscodeJobStatus, UserRole } from "@class-platform/shared";

export const LEVEL_LABELS: Record<CourseLevel, string> = {
  BEGINNER: "入门",
  INTERMEDIATE: "进阶",
  ADVANCED: "实战"
};

export const LEVEL_OPTIONS: { value: CourseLevel; label: string }[] = [
  { value: "BEGINNER", label: "入门" },
  { value: "INTERMEDIATE", label: "进阶" },
  { value: "ADVANCED", label: "实战" }
];

export const SORT_OPTIONS: { value: "latest" | "popular" | "rating"; label: string }[] = [
  { value: "latest", label: "最新" },
  { value: "popular", label: "最热" },
  { value: "rating", label: "评分" }
];

/** 课程广场默认分类（后端分类为自由字符串，前端提供常用快捷筛选）。 */
export const COURSE_CATEGORIES = [
  "计算机基础",
  "编程开发",
  "人工智能",
  "数据科学",
  "网络与安全",
  "设计创意",
  "语言学习",
  "职业素养"
];

export const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: "学员",
  INSTRUCTOR: "讲师",
  ADMIN: "管理员"
};

export const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: "STUDENT", label: "学员" },
  { value: "INSTRUCTOR", label: "讲师" },
  { value: "ADMIN", label: "管理员" }
];

export const STATUS_LABELS: Record<CourseStatus, string> = {
  DRAFT: "草稿",
  PUBLISHED: "已发布",
  ARCHIVED: "已归档"
};

export const MEDIA_STATUS_LABELS: Record<MediaStatus, string> = {
  UPLOADING: "上传中",
  PENDING: "排队中",
  PROCESSING: "转码中",
  READY: "已就绪",
  FAILED: "转码失败"
};

export const TRANSCODE_STATUS_LABELS: Record<TranscodeJobStatus, string> = {
  PENDING: "排队中",
  PROCESSING: "转码中",
  READY: "已就绪",
  FAILED: "失败"
};

export const STATUS_BADGE_CLASS: Record<CourseStatus, string> = {
  DRAFT: "bg-amber-100 text-amber-700",
  PUBLISHED: "bg-emerald-100 text-emerald-700",
  ARCHIVED: "bg-slate-200 text-slate-600"
};

export const MEDIA_STATUS_BADGE_CLASS: Record<MediaStatus, string> = {
  UPLOADING: "bg-blue-100 text-blue-700",
  PENDING: "bg-amber-100 text-amber-700",
  PROCESSING: "bg-blue-100 text-blue-700",
  READY: "bg-emerald-100 text-emerald-700",
  FAILED: "bg-rose-100 text-rose-700"
};
