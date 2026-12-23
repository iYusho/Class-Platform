import { randomUUID } from "node:crypto";
import { AppError } from "./errors.js";
import type { ApiEnv } from "../env.js";

export const MOCK_ISSUER = "mock://class-platform";

export interface OidcClaimsInput {
  issuer: string;
  subject: string;
  personId: string;
  name: string;
  email?: string | null;
  avatarUrl?: string | null;
  oucId?: string | null;
  oucUserType?: string | null;
  personTypes?: string[];
}

export interface SyncedUser {
  id: string;
  personId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  oucId: string | null;
  oucUserType: string | null;
  personTypes: unknown;
  role: string;
}

export interface UserRowLike extends SyncedUser {}

/**
 * Minimal structural subset of PrismaClient used for identity sync. Injected as
 * a parameter so unit tests can supply an in-memory fake.
 */
export interface OidcSyncDb {
  user: {
    upsert(args: {
      where: { personId: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    }): Promise<UserRowLike>;
    update(args: {
      where: { id: string };
      data: Record<string, unknown>;
    }): Promise<unknown>;
  };
  userIdentity: {
    findUnique(args: {
      where: { issuer_subject: { issuer: string; subject: string } };
    }): Promise<{ userId: string } | null>;
    upsert(args: {
      where: { issuer_subject: { issuer: string; subject: string } };
      update: Record<string, unknown>;
      create: { userId: string; issuer: string; subject: string };
    }): Promise<unknown>;
  };
}

/** Narrow a real PrismaClient to the structural subset used by identity sync (tests inject fakes). */
export function asOidcSyncDb(prisma: unknown): OidcSyncDb {
  return prisma as OidcSyncDb;
}

/**
 * Sync profile fields from OIDC/IAM claims into the local user, binding
 * `(issuer, subject)` into `user_identities`.
 *
 * HARD RULES (docs/architecture.md §3):
 * - identity is keyed by `person_id` (UUID), never by email / ouc_id / name
 * - this function NEVER touches `role`: locally granted INSTRUCTOR/ADMIN roles
 *   must survive OIDC profile syncs; `person_types` / `ouc_user_type` are
 *   informational only and are not used for authorization
 * - missing `email` / `ouc_id` / `ouc_real_profile_picture` are tolerated
 * - an `(issuer, subject)` identity already bound to a different user is a conflict
 */
export async function syncOidcUser(db: OidcSyncDb, claims: OidcClaimsInput): Promise<SyncedUser> {
  const profileUpdate = {
    name: claims.name,
    email: claims.email ?? null,
    avatarUrl: claims.avatarUrl ?? null,
    oucId: claims.oucId ?? null,
    oucUserType: claims.oucUserType ?? null,
    personTypes: claims.personTypes ?? []
  };

  const user = await db.user.upsert({
    where: { personId: claims.personId },
    // NOTE: deliberately no `role` here — never overwrite locally granted roles.
    update: profileUpdate,
    create: { personId: claims.personId, role: "STUDENT", ...profileUpdate }
  });

  const existingIdentity = await db.userIdentity.findUnique({
    where: { issuer_subject: { issuer: claims.issuer, subject: claims.subject } }
  });
  if (existingIdentity && existingIdentity.userId !== user.id) {
    throw AppError.conflict("该身份已绑定到其他账号", { issuer: claims.issuer, subject: claims.subject });
  }
  await db.userIdentity.upsert({
    where: { issuer_subject: { issuer: claims.issuer, subject: claims.subject } },
    update: { userId: user.id },
    create: { userId: user.id, issuer: claims.issuer, subject: claims.subject }
  });

  return user;
}

/** Explicitly set a role (admin panel / preauthorize), bypassing the sync rule. */
export async function grantUserRole(
  db: OidcSyncDb,
  userId: string,
  role: "STUDENT" | "INSTRUCTOR" | "ADMIN"
): Promise<void> {
  await db.user.update({ where: { id: userId }, data: { role } });
}

export interface MockPerson {
  personId: string;
  name: string;
  email: string | null;
  oucId: string | null;
  oucUserType: string | null;
  avatarUrl: string | null;
  personTypes: string[];
  role?: "STUDENT" | "INSTRUCTOR" | "ADMIN";
}

/** Fixed person ids so repeated preset logins reuse the same local user. */
export const MOCK_LOGIN_PRESETS: Record<string, MockPerson> = {
  student: {
    personId: "aaaaaaaa-1111-4111-8111-111111111111",
    name: "李同学",
    email: "student@itouc.cn",
    oucId: "20210001",
    oucUserType: "undergrad",
    avatarUrl: null,
    personTypes: ["member", "undergrad"],
    role: "STUDENT"
  },
  instructor: {
    personId: "bbbbbbbb-2222-4222-8222-222222222222",
    name: "陈讲师",
    email: "instructor@itouc.cn",
    oucId: "T1024",
    oucUserType: "faculty",
    avatarUrl: null,
    personTypes: ["member", "faculty"],
    role: "INSTRUCTOR"
  },
  admin: {
    personId: "cccccccc-3333-4333-8333-333333333333",
    name: "平台管理员",
    email: "admin@itouc.cn",
    oucId: "T0001",
    oucUserType: "staff",
    avatarUrl: null,
    personTypes: ["member", "staff"],
    role: "ADMIN"
  },
  postgrad_no_avatar: {
    personId: "dddddddd-4444-4444-8444-444444444444",
    name: "研究生张三",
    email: null,
    oucId: "S20230001",
    oucUserType: "postgrad",
    avatarUrl: null,
    personTypes: ["member", "postgrad"],
    role: "STUDENT"
  },
  visitor_empty: {
    personId: "eeeeeeee-5555-4555-8555-555555555555",
    name: "访客用户",
    email: null,
    oucId: null,
    oucUserType: null,
    avatarUrl: null,
    personTypes: [],
    role: "STUDENT"
  }
};

export interface MockLoginResolved {
  claims: OidcClaimsInput;
  role?: "STUDENT" | "INSTRUCTOR" | "ADMIN";
}

/**
 * Resolve a MockLoginSchema payload (preset + custom claims) into OIDC-like
 * claims. Custom fields override preset defaults; both are optional, so a bare
 * `{ preset: "student" }` or even `{}` (fresh random student) works.
 */
export function resolveMockLogin(
  input: {
    preset?: string;
    personId?: string;
    sub?: string;
    name?: string;
    email?: string | null;
    oucId?: string | null;
    oucUserType?: string | null;
    personTypes?: string[];
    avatarUrl?: string | null;
    role?: "STUDENT" | "INSTRUCTOR" | "ADMIN";
  },
  issuer = MOCK_ISSUER
): MockLoginResolved {
  const preset = input.preset ? MOCK_LOGIN_PRESETS[input.preset] : undefined;
  if (input.preset && !preset) {
    throw AppError.validation("未知的 mock 登录预设", { preset: input.preset });
  }
  const personId = input.personId ?? preset?.personId ?? randomUUID();
  const claims: OidcClaimsInput = {
    issuer,
    subject: input.sub ?? personId,
    personId,
    name: input.name ?? preset?.name ?? "Mock 用户",
    email: input.email !== undefined ? input.email : (preset?.email ?? null),
    avatarUrl: input.avatarUrl !== undefined ? input.avatarUrl : (preset?.avatarUrl ?? null),
    oucId: input.oucId !== undefined ? input.oucId : (preset?.oucId ?? null),
    oucUserType: input.oucUserType !== undefined ? input.oucUserType : (preset?.oucUserType ?? null),
    personTypes: input.personTypes ?? preset?.personTypes ?? []
  };
  return { claims, role: input.role ?? preset?.role };
}

export interface IamPerson {
  personId: string;
  name: string;
  email: string | null;
  oucId: string | null;
  oucUserType: string | null;
  avatarUrl: string | null;
  personTypes: string[];
}

const MOCK_DIRECTORY: IamPerson[] = [
  {
    personId: "aaaaaaaa-1111-4111-8111-111111111111",
    name: "李同学",
    email: "student@itouc.cn",
    oucId: "20210001",
    oucUserType: "undergrad",
    avatarUrl: null,
    personTypes: ["member", "undergrad"]
  },
  {
    personId: "bbbbbbbb-2222-4222-8222-222222222222",
    name: "陈讲师",
    email: "instructor@itouc.cn",
    oucId: "T1024",
    oucUserType: "faculty",
    avatarUrl: null,
    personTypes: ["member", "faculty"]
  },
  {
    personId: "dddddddd-4444-4444-8444-444444444444",
    name: "研究生张三",
    email: null,
    oucId: "S20230001",
    oucUserType: "postgrad",
    avatarUrl: null,
    personTypes: ["member", "postgrad"]
  },
  {
    personId: "eeeeeeee-5555-4555-8555-555555555555",
    name: "访客用户",
    email: null,
    oucId: null,
    oucUserType: null,
    avatarUrl: null,
    personTypes: []
  }
];

/** Mock IAM directory search (AUTH_MODE=mock). Matches on name / oucId / email / personId. */
export function mockSearchIamPeople(field: string, q: string): IamPerson[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return [...MOCK_DIRECTORY];
  return MOCK_DIRECTORY.filter((person) => {
    const haystack =
      field === "name"
        ? person.name
        : field === "email"
          ? (person.email ?? "")
          : field === "student_no"
            ? (person.oucId ?? "")
            : field === "keycloak_sub"
              ? person.personId
              : `${person.name} ${person.email ?? ""} ${person.oucId ?? ""} ${person.personId}`;
    return haystack.toLowerCase().includes(needle);
  });
}

async function fetchIamMachineToken(env: ApiEnv["iam"]): Promise<string> {
  const tokenUrl = `${env.baseUrl}/oauth/token`;
  const response = await fetch(tokenUrl, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env.machineClientId,
      client_secret: env.machineClientSecret,
      audience: env.audience
    })
  });
  if (!response.ok) {
    throw AppError.iamUnavailable(`IAM token endpoint returned ${response.status}`);
  }
  const body = (await response.json()) as { access_token?: string };
  if (!body.access_token) {
    throw AppError.iamUnavailable("IAM token response missing access_token");
  }
  return body.access_token;
}

/** Proxy search against the live ITStudio IAM machine API. */
export async function searchIamPeople(env: ApiEnv, field: string, q: string): Promise<IamPerson[]> {
  if (env.authMode === "mock" || !env.iam.machineClientId || !env.iam.machineClientSecret) {
    return mockSearchIamPeople(field, q);
  }
  try {
    const token = await fetchIamMachineToken(env.iam);
    const url = `${env.iam.baseUrl}/directory/people/search?${new URLSearchParams({ field, q })}`;
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${token}` }
    });
    if (!response.ok) {
      throw AppError.iamUnavailable(`IAM people search returned ${response.status}`);
    }
    const body = (await response.json()) as { items?: IamPerson[] } | IamPerson[];
    const items = Array.isArray(body) ? body : (body.items ?? []);
    return items.map((item) => ({
      personId: item.personId,
      name: item.name,
      email: item.email ?? null,
      oucId: item.oucId ?? null,
      oucUserType: item.oucUserType ?? null,
      avatarUrl: item.avatarUrl ?? null,
      personTypes: Array.isArray(item.personTypes) ? item.personTypes : []
    }));
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw AppError.iamUnavailable("无法连接 ITStudio IAM 服务");
  }
}
