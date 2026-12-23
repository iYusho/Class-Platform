import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MOCK_ISSUER,
  MOCK_LOGIN_PRESETS,
  type OidcSyncDb,
  type SyncedUser,
  resolveMockLogin,
  syncOidcUser
} from "./iam.js";
import { AppError } from "./errors.js";

/**
 * In-memory fake of the PrismaClient subset used by identity sync.
 * Records every write so tests can assert role preservation.
 */
function createFakeDb(): OidcSyncDb & {
  users: Map<string, SyncedUser & { role: string }>;
  identities: Map<string, string>;
  roleWrites: Array<{ where: { id: string }; data: Record<string, unknown> }>;
  profileWrites: Array<Record<string, unknown>>;
} {
  const users = new Map<string, SyncedUser & { role: string }>();
  const identities = new Map<string, string>();
  const roleWrites: Array<{ where: { id: string }; data: Record<string, unknown> }> = [];
  const profileWrites: Array<Record<string, unknown>> = [];

  let seq = 0;
  const impl = {
    user: {
      async upsert(args: {
        where: { personId: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }): Promise<SyncedUser & { role: string }> {
        profileWrites.push(args.update);
        const existing = users.get(args.where.personId);
        if (existing) {
          Object.assign(existing, args.update);
          return existing;
        }
        seq += 1;
        const created = {
          id: `db-user-${seq}`,
          personId: args.where.personId,
          name: "unknown",
          email: null,
          avatarUrl: null,
          oucId: null,
          oucUserType: null,
          personTypes: [],
          role: "STUDENT",
          ...args.create
        } as SyncedUser & { role: string };
        users.set(args.where.personId, created);
        return created;
      },
      async update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown> {
        roleWrites.push(args);
        for (const user of users.values()) {
          if (user.id === args.where.id) {
            Object.assign(user, args.data);
            return user;
          }
        }
        throw new Error(`user ${args.where.id} not found`);
      }
    },
    userIdentity: {
      async findUnique(args: {
        where: { issuer_subject: { issuer: string; subject: string } };
      }): Promise<{ userId: string } | null> {
        const { issuer, subject } = args.where.issuer_subject;
        const key = `${issuer}|${subject}`;
        const userId = identities.get(key);
        return userId ? { userId } : null;
      },
      async upsert(args: {
        where: { issuer_subject: { issuer: string; subject: string } };
        create: { userId: string; issuer: string; subject: string };
      }): Promise<unknown> {
        const { issuer, subject } = args.where.issuer_subject;
        const key = `${issuer}|${subject}`;
        identities.set(key, args.create.userId);
        return { ...args.create };
      }
    }
  };
  const db = Object.assign(impl, { users, identities, roleWrites, profileWrites });
  return db as unknown as ReturnType<typeof createFakeDb>;
}

const BASE_CLAIMS = {
  issuer: MOCK_ISSUER,
  subject: "keycloak-sub-1",
  personId: "123e4567-e89b-42d3-a456-426614174000",
  name: "测试用户",
  email: null,
  avatarUrl: null,
  oucId: null,
  oucUserType: null,
  personTypes: []
};

test("syncOidcUser creates a new STUDENT user and binds the (issuer, subject) identity", async () => {
  const db = createFakeDb();
  const user = await syncOidcUser(db, { ...BASE_CLAIMS, name: "新用户", email: "x@itouc.cn" });
  assert.equal(user.role, "STUDENT");
  assert.equal(user.name, "新用户");
  assert.equal(user.email, "x@itouc.cn");
  assert.equal(
    db.identities.get(`${MOCK_ISSUER}|keycloak-sub-1`),
    user.id,
    "identity must be bound into user_identities"
  );
});

test("OIDC profile sync NEVER overwrites locally granted INSTRUCTOR/ADMIN roles", async () => {
  const db = createFakeDb();
  const first = await syncOidcUser(db, BASE_CLAIMS);
  assert.equal(first.role, "STUDENT");

  // locally grant INSTRUCTOR (simulating an ADMIN action in the panel)
  await db.user.update({ where: { id: first.id }, data: { role: "INSTRUCTOR" } });

  // a later OIDC login with the same person_id must not downgrade the role,
  // even though the upstream claims carry no role and person_types say "postgrad"
  const second = await syncOidcUser(db, {
    ...BASE_CLAIMS,
    name: "改名后的用户",
    personTypes: ["member", "postgrad"],
    oucUserType: "postgrad"
  });
  assert.equal(second.id, first.id, "same person_id must resolve to the same local user");
  assert.equal(second.role, "INSTRUCTOR", "OIDC sync must preserve INSTRUCTOR");
  assert.equal(second.name, "改名后的用户", "profile fields still sync");
  assert.deepEqual(db.roleWrites, [
    { where: { id: first.id }, data: { role: "INSTRUCTOR" } }
  ]);
  for (const write of db.profileWrites) {
    assert.ok(!("role" in write), "sync profile writes must never include a role key");
  }
});

test("OIDC sync keeps ADMIN role and tolerates missing email/oucId/avatar", async () => {
  const db = createFakeDb();
  const first = await syncOidcUser(db, BASE_CLAIMS);
  await db.user.update({ where: { id: first.id }, data: { role: "ADMIN" } });

  const synced = await syncOidcUser(db, {
    ...BASE_CLAIMS,
    email: undefined,
    avatarUrl: undefined,
    oucId: undefined,
    oucUserType: undefined
  });
  assert.equal(synced.role, "ADMIN");
  assert.equal(synced.email, null);
  assert.equal(synced.oucId, null);
  assert.equal(synced.avatarUrl, null);
});

test("OIDC sync rejects a (issuer, subject) identity already bound to another user", async () => {
  const db = createFakeDb();
  await syncOidcUser(db, BASE_CLAIMS);
  await assert.rejects(
    syncOidcUser(db, { ...BASE_CLAIMS, personId: "999e4567-e89b-42d3-a456-426614174000" }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 409);
      assert.equal(error.code, "CONFLICT");
      return true;
    }
  );
});

test("resolveMockLogin applies presets and keeps custom claim overrides", () => {
  const instructor = resolveMockLogin({ preset: "instructor" });
  assert.equal(instructor.claims.personId, MOCK_LOGIN_PRESETS.instructor.personId);
  assert.equal(instructor.claims.name, "陈讲师");
  assert.equal(instructor.role, "INSTRUCTOR");
  assert.ok(instructor.claims.subject);

  const overridden = resolveMockLogin({
    preset: "student",
    name: "自定义同学",
    role: "ADMIN",
    email: "custom@itouc.cn"
  });
  assert.equal(overridden.claims.name, "自定义同学");
  assert.equal(overridden.claims.email, "custom@itouc.cn");
  assert.equal(overridden.role, "ADMIN");

  const empty = resolveMockLogin({});
  assert.ok(empty.claims.personId);
  assert.equal(empty.claims.name, "Mock 用户");
  assert.equal(empty.role, undefined);
});

test("resolveMockLogin covers missing-field boundary presets", () => {
  const postgrad = resolveMockLogin({ preset: "postgrad_no_avatar" });
  assert.equal(postgrad.claims.email, null);
  assert.equal(postgrad.claims.avatarUrl, null);
  assert.equal(postgrad.claims.oucId, "S20230001");

  const visitor = resolveMockLogin({ preset: "visitor_empty" });
  assert.equal(visitor.claims.email, null);
  assert.equal(visitor.claims.oucId, null);
  assert.equal(visitor.claims.oucUserType, null);
  assert.equal(visitor.claims.avatarUrl, null);
  assert.deepEqual(visitor.claims.personTypes, []);
});

test("resolveMockLogin rejects unknown presets", () => {
  assert.throws(() => resolveMockLogin({ preset: "superuser" } as never), AppError);
});

test("mock login into an existing INSTRUCTOR account preserves the granted role", async () => {
  const db = createFakeDb();
  const preset = MOCK_LOGIN_PRESETS.instructor;
  const user = await syncOidcUser(db, {
    issuer: MOCK_ISSUER,
    subject: preset.personId,
    personId: preset.personId,
    name: preset.name,
    email: preset.email,
    avatarUrl: preset.avatarUrl,
    oucId: preset.oucId,
    oucUserType: preset.oucUserType,
    personTypes: preset.personTypes
  });
  assert.equal(user.role, "STUDENT", "fresh sync starts as STUDENT");
  await db.user.update({ where: { id: user.id }, data: { role: "INSTRUCTOR" } });

  // re-login with the same preset (no explicit role override in the request)
  const resolved = resolveMockLogin({ preset: "instructor" });
  assert.equal(resolved.role, "INSTRUCTOR");
  const reSynced = await syncOidcUser(db, resolved.claims);
  assert.equal(reSynced.role, "INSTRUCTOR", "role must survive re-login");
});
