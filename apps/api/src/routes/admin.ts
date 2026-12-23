import { z } from "zod";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { PreauthorizeInstructorSchema, UpdateUserRoleSchema } from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import { mockSearchIamPeople, searchIamPeople } from "../lib/iam.js";
import type { ApiEnv } from "../env.js";

import { ensureRole, requireUser } from "../lib/request-auth.js";

const ListUsersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  role: z.enum(["STUDENT", "INSTRUCTOR", "ADMIN"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});

const PeopleSearchQuerySchema = z.object({
  field: z.enum(["student_no", "email", "keycloak_sub", "name"]).default("name"),
  q: z.string().trim().max(120).default("")
});

export async function adminRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;

  const requireAdmin = async (request: FastifyRequest) => {
    const user = await requireUser(request, prisma, env);
    ensureRole(user, ["ADMIN"]);
    return user;
  };

  app.get("/api/admin/users", async (request) => {
    await requireAdmin(request);
    const query = parseWith(ListUsersQuerySchema, request.query);

    const where = {
      ...(query.role ? { role: query.role } : {}),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q, mode: "insensitive" as const } },
              { email: { contains: query.q, mode: "insensitive" as const } },
              { oucId: { contains: query.q, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
        select: {
          id: true,
          personId: true,
          name: true,
          email: true,
          avatarUrl: true,
          oucId: true,
          oucUserType: true,
          personTypes: true,
          role: true,
          createdAt: true
        }
      }),
      prisma.user.count({ where })
    ]);

    return { items, total, page: query.page, pageSize: query.pageSize };
  });

  app.patch("/api/admin/users/:id/role", async (request) => {
    const admin = await requireAdmin(request);
    const { id } = request.params as { id: string };
    const body = parseWith(UpdateUserRoleSchema, request.body);

    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) {
      throw AppError.notFound("用户不存在");
    }
    if (target.id === admin.id && body.role !== "ADMIN") {
      throw AppError.conflict("不能降级自己的 ADMIN 角色");
    }
    await prisma.user.update({ where: { id: target.id }, data: { role: body.role } });
    const updated = await prisma.user.findUnique({ where: { id: target.id } });
    return { user: updated };
  });

  app.get("/api/admin/iam/people/search", async (request) => {
    await requireAdmin(request);
    const query = parseWith(PeopleSearchQuerySchema, request.query);

    if (env.authMode === "mock") {
      const items = mockSearchIamPeople(query.field, query.q);
      return { items, total: items.length, mode: "mock" as const };
    }

    const items = await searchIamPeople(env, query.field, query.q);
    return { items, total: items.length, mode: "live" as const };
  });

  app.post("/api/admin/iam/instructors/preauthorize", async (request) => {
    await requireAdmin(request);
    const body = parseWith(PreauthorizeInstructorSchema, request.body);

    // Pre-create/update the local user keyed by person_id (never email/oucId)
    // and explicitly grant the INSTRUCTOR role. No (issuer, subject) identity
    // is bound here since the user has not logged in via OIDC yet.
    const user = await prisma.user.upsert({
      where: { personId: body.personId },
      update: {
        name: body.name,
        email: body.email ?? null,
        oucId: body.oucId ?? null,
        oucUserType: body.oucUserType ?? null,
        ...(body.personTypes ? { personTypes: body.personTypes } : {}),
        role: "INSTRUCTOR"
      },
      create: {
        personId: body.personId,
        name: body.name,
        email: body.email ?? null,
        oucId: body.oucId ?? null,
        oucUserType: body.oucUserType ?? null,
        personTypes: body.personTypes ?? [],
        role: "INSTRUCTOR"
      }
    });
    return { user };
  });
}
