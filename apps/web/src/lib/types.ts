import type { CourseLevel, CourseStatus, MediaStatus, TranscodeJobStatus, UserRole } from "@class-platform/shared";

/** 当前登录用户（与 GET /api/auth/me -> { user } 对齐） */
export interface SessionUser {
  id: string;
  personId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  oucId: string | null;
  oucUserType: string | null;
  personTypes: string[];
  role: UserRole;
}

export interface InstructorBrief {
  id: string;
  name: string;
}

export interface CourseSummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  coverUrl: string | null;
  category: string;
  level: CourseLevel;
  status?: CourseStatus;
  ratingAvg: number;
  reviewCount: number;
  enrollmentCount: number;
  lessonCount: number;
  totalDurationSec: number;
  instructor: InstructorBrief;
  createdAt: string;
}

export interface CourseQueryResult {
  items: CourseSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LessonBrief {
  id: string;
  title: string;
  description?: string | null;
  mediaAssetId?: string | null;
  durationSec: number;
  isFreePreview: boolean;
  isCompleted?: boolean;
  sortOrder?: number;
}

export interface ChapterBrief {
  id: string;
  title: string;
  sortOrder: number;
  lessons: LessonBrief[];
}

export interface CourseReviewBrief {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  user: InstructorBrief;
}

export interface CourseDetail extends CourseSummary {
  description: string;
  chapters: ChapterBrief[];
  reviews: CourseReviewBrief[];
  enrolled: boolean;
  enrollment?: EnrollmentBrief | null;
}

export interface EnrollmentBrief {
  id: string;
  progressPct: number;
  completedCount: number;
  totalLessons: number;
  lastLessonId?: string | null;
  lastPositionSec?: number;
  lastLearnedAt?: string | null;
}

export interface EnrollmentWithCourse extends EnrollmentBrief {
  course: CourseSummary;
}

export interface LessonPlayInfo {
  lesson: LessonBrief;
  course: {
    id: string;
    slug: string;
    title: string;
    chapters: ChapterBrief[];
  };
  masterPlaylistUrl: string;
  durationSec: number;
  lastPositionSec: number;
  maxPositionSec: number;
  isCompleted: boolean;
  nextLessonId: string | null;
}

export interface NoteBrief {
  id: string;
  timestampSec: number;
  content: string;
  isPublic: boolean;
  createdAt: string;
  user: InstructorBrief;
}

export interface AnswerBrief {
  id: string;
  content: string;
  isAccepted: boolean;
  createdAt: string;
  user: InstructorBrief;
}

export interface QuestionBrief {
  id: string;
  title: string;
  content: string;
  timestampSec: number | null;
  isResolved: boolean;
  createdAt: string;
  user: InstructorBrief;
  answers: AnswerBrief[];
}

export interface MediaAssetBrief {
  id: string;
  filename: string;
  originalFilename?: string;
  mimeType?: string;
  fileSize: number;
  durationSec?: number | null;
  status: MediaStatus;
  createdAt: string;
}

export interface MediaStatusInfo {
  mediaAsset: MediaAssetBrief;
  transcodeJob: {
    id: string;
    status: TranscodeJobStatus;
    progressPct: number;
    error?: string | null;
    updatedAt?: string;
  } | null;
}

export interface AdminUserBrief {
  id: string;
  personId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  oucId: string | null;
  oucUserType: string | null;
  personTypes: string[];
  role: UserRole;
  createdAt: string;
}

export interface IamPerson {
  personId: string;
  name: string;
  email?: string | null;
  oucId?: string | null;
  oucUserType?: string | null;
  personTypes?: string[];
}
