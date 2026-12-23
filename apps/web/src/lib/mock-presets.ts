import type { UserRole } from "@class-platform/shared";

export interface MockLoginPreset {
  key: "student" | "instructor" | "admin" | "postgrad_no_avatar" | "visitor_empty";
  label: string;
  description: string;
  role: UserRole;
  /** 演示缺失字段的边界用例说明 */
  edgeCase?: string;
}

/**
 * Mock 登录预设（AUTH_MODE=mock 时与后端 MockLoginSchema.preset 对齐）。
 * postgrad_no_avatar / visitor_empty 覆盖头像与身份字段缺失的兜底场景。
 */
export const MOCK_LOGIN_PRESETS: MockLoginPreset[] = [
  {
    key: "student",
    label: "本科生学员",
    description: "含头像与学号的完整学员档案",
    role: "STUDENT"
  },
  {
    key: "instructor",
    label: "课程讲师",
    description: "已授予讲师角色的教师账号",
    role: "INSTRUCTOR"
  },
  {
    key: "admin",
    label: "平台管理员",
    description: "可访问用户授权后台",
    role: "ADMIN"
  },
  {
    key: "postgrad_no_avatar",
    label: "研究生（无头像）",
    description: "研究生/教工无 ouc_real_profile_picture，演示文字首字母头像兜底",
    role: "STUDENT",
    edgeCase: "avatarUrl 为空"
  },
  {
    key: "visitor_empty",
    label: "校外访客（字段缺失）",
    description: "email / oucId / 身份类型均为空的边界用例",
    role: "STUDENT",
    edgeCase: "多数 IAM 字段为空"
  }
];
