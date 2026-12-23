import type { FastifyInstance } from "fastify";
import { MockLoginSchema } from "@class-platform/shared";
import type { PrismaClient } from "@class-platform/db";
import { AppError, parseWith } from "../lib/errors.js";
import type { ApiEnv } from "../env.js";
import { MOCK_ISSUER, asOidcSyncDb, resolveMockLogin, syncOidcUser } from "../lib/iam.js";
import { requireUser, startSession, clearSession, getOptionalUser } from "../lib/request-auth.js";
import { OIDC_REDIRECT_COOKIE, OIDC_STATE_COOKIE, OIDC_VERIFIER_COOKIE } from "../lib/session.js";
import {
  buildAuthorizeUrl,
  buildEndSessionUrl,
  discoverOidc,
  exchangeAuthorizationCode,
  generatePkcePair,
  mapIdTokenClaims,
  verifyIdToken
} from "../lib/oidc.js";

const OIDC_COOKIE_OPTIONS = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  maxAge: 600
};

export function publicUser(user: {
  id: string;
  personId: string;
  name: string;
  email: string | null;
  avatarUrl: string | null;
  oucId: string | null;
  oucUserType: string | null;
  personTypes: unknown;
  role: string;
  createdAt?: Date | null;
}) {
  return {
    id: user.id,
    personId: user.personId,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
    oucId: user.oucId,
    oucUserType: user.oucUserType,
    personTypes: user.personTypes,
    role: user.role,
    createdAt: user.createdAt ?? null
  };
}

export async function authRoutes(
  app: FastifyInstance,
  opts: { env: ApiEnv; prisma: PrismaClient }
): Promise<void> {
  const { env, prisma } = opts;

  app.get("/api/auth/config", async () => {
    return {
      authMode: env.authMode,
      oidcConfigured: Boolean(env.oidc.issuerUrl && env.oidc.clientId)
    };
  });

  app.get("/api/auth/oidc/login", async (request, reply) => {
    if (env.authMode !== "oidc" || !env.oidc.issuerUrl || !env.oidc.clientId) {
      // Mock mode: honour `?redirect=/`, otherwise return guidance.
      const redirect = (request.query as { redirect?: string }).redirect;
      if (redirect) {
        return reply.redirect(redirect);
      }
      return {
        message: "当前 AUTH_MODE=mock，请使用 POST /api/auth/mock/login 完成模拟登录",
        mockLoginEndpoint: "/api/auth/mock/login"
      };
    }

    const discovery = await discoverOidc(env.oidc.issuerUrl);
    const { verifier, challenge } = generatePkcePair();
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const redirectTo = buildAuthorizeUrl(discovery, {
      clientId: env.oidc.clientId,
      redirectUri: env.oidc.redirectUri,
      scopes: env.oidc.scopes,
      state,
      codeChallenge: challenge
    });

    const redirect = (request.query as { redirect?: string }).redirect ?? "/";
    reply.setCookie(OIDC_STATE_COOKIE, state, OIDC_COOKIE_OPTIONS);
    reply.setCookie(OIDC_VERIFIER_COOKIE, verifier, OIDC_COOKIE_OPTIONS);
    reply.setCookie(OIDC_REDIRECT_COOKIE, redirect, OIDC_COOKIE_OPTIONS);
    return reply.redirect(redirectTo);
  });

  app.get("/api/auth/oidc/callback", async (request, reply) => {
    if (env.authMode !== "oidc" || !env.oidc.issuerUrl || !env.oidc.clientId) {
      throw AppError.forbidden("当前未启用 OIDC 登录");
    }
    const query = request.query as { code?: string; state?: string; error?: string };
    if (query.error) {
      throw AppError.unauthorized(`OIDC 授权失败: ${query.error}`);
    }
    if (!query.code || !query.state) {
      throw AppError.validation("OIDC 回调缺少 code / state");
    }
    const stateCookie = request.cookies[OIDC_STATE_COOKIE];
    const verifier = request.cookies[OIDC_VERIFIER_COOKIE];
    const storedRedirect = request.cookies[OIDC_REDIRECT_COOKIE] ?? "/";
    if (!stateCookie || stateCookie !== query.state || !verifier) {
      throw AppError.unauthorized("OIDC state 校验失败，请重新发起登录");
    }

    const discovery = await discoverOidc(env.oidc.issuerUrl);
    const tokens = await exchangeAuthorizationCode(discovery, {
      clientId: env.oidc.clientId,
      clientSecret: env.oidc.clientSecret,
      redirectUri: env.oidc.redirectUri,
      code: query.code,
      verifier
    });
    const claims = await verifyIdToken(tokens.idToken, {
      issuer: env.oidc.issuerUrl,
      audience: env.oidc.clientId,
      jwksUri: discovery.jwks_uri
    });
    const profile = mapIdTokenClaims(claims);

    const user = await syncOidcUser(asOidcSyncDb(prisma), {
      issuer: env.oidc.issuerUrl,
      subject: profile.subject,
      personId: profile.personId,
      name: profile.name,
      email: profile.email,
      avatarUrl: profile.avatarUrl,
      oucId: profile.oucId,
      oucUserType: profile.oucUserType,
      personTypes: profile.personTypes
    });

    startSession(reply, env, user);
    reply.clearCookie(OIDC_STATE_COOKIE, { path: "/" });
    reply.clearCookie(OIDC_VERIFIER_COOKIE, { path: "/" });
    reply.clearCookie(OIDC_REDIRECT_COOKIE, { path: "/" });

    const safeRedirect = storedRedirect.startsWith("/") ? storedRedirect : "/";
    return reply.redirect(safeRedirect);
  });

  app.post("/api/auth/mock/login", async (request, reply) => {
    if (env.authMode !== "mock") {
      throw AppError.forbidden("mock 登录仅在 AUTH_MODE=mock 下开放，生产环境禁止使用");
    }
    const input = parseWith(MockLoginSchema, request.body ?? {});
    const { claims, role } = resolveMockLogin(input, MOCK_ISSUER);

    const user = await syncOidcUser(asOidcSyncDb(prisma), claims);
    // Mock login explicitly requests a role (it IS the authorization source in
    // mock mode); profile syncs via OIDC never do this — see syncOidcUser.
    let finalUser = user;
    if (role && role !== user.role) {
      await prisma.user.update({ where: { id: user.id }, data: { role } });
      finalUser = (await prisma.user.findUnique({ where: { id: user.id } }))!;
    }

    const token = startSession(reply, env, finalUser);
    return { user: publicUser(finalUser), token };
  });

  app.post("/api/auth/logout", async (request, reply) => {
    clearSession(reply);
    return { ok: true, endSessionUrl: buildEndSessionUrl(env) };
  });

  app.get("/api/auth/me", async (request) => {
    const user = await requireUser(request, prisma, env);
    return { user: publicUser(user) };
  });

  // Convenience for the web app: silent session probe (null user instead of 401).
  app.get("/api/auth/session", async (request) => {
    const user = await getOptionalUser(request, prisma, env);
    return { user: user ? publicUser(user) : null };
  });
}
