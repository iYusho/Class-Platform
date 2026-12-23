import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_COOKIE_NAME,
  extractSessionToken,
  ensureAuthenticated,
  ensureRole,
  signSessionToken,
  verifySessionToken
} from "./session.js";
import { AppError } from "./errors.js";

const SECRET = "unit-test-session-secret-0123456789abcdef";

test("signSessionToken -> verifySessionToken round trip", () => {
  const token = signSessionToken({ userId: "user-1", role: "STUDENT" }, SECRET, 3600);
  const payload = verifySessionToken(token, SECRET);
  assert.ok(payload);
  assert.equal(payload.userId, "user-1");
  assert.equal(payload.role, "STUDENT");
  assert.ok(payload.exp > payload.iat);
  assert.equal(payload.exp - payload.iat, 3600);
});

test("verifySessionToken rejects tampered payloads", () => {
  const token = signSessionToken({ userId: "user-1", role: "STUDENT" }, SECRET, 3600);
  const [body, signature] = token.split(".");
  // tamper with the body (privilege escalation attempt)
  const forgedBody = Buffer.from(
    JSON.stringify({ userId: "user-1", role: "ADMIN", iat: 1, exp: 9999999999 })
  ).toString("base64url");
  assert.equal(verifySessionToken(`${forgedBody}.${signature}`, SECRET), null);
  // tampered signature
  assert.equal(verifySessionToken(`${body}.${"A".repeat(signature.length)}`, SECRET), null);
});

test("verifySessionToken rejects tokens signed with a different secret", () => {
  const token = signSessionToken({ userId: "user-1", role: "STUDENT" }, SECRET, 3600);
  assert.equal(verifySessionToken(token, "another-secret-0123456789abcdef-000000"), null);
});

test("verifySessionToken rejects expired tokens", () => {
  const now = 1_700_000_000_000;
  const token = signSessionToken({ userId: "user-1", role: "STUDENT" }, SECRET, 60, now);
  assert.ok(verifySessionToken(token, SECRET, now + 59_000));
  assert.equal(verifySessionToken(token, SECRET, now + 61_000), null);
});

test("verifySessionToken rejects malformed tokens", () => {
  assert.equal(verifySessionToken("", SECRET), null);
  assert.equal(verifySessionToken("not-a-token", SECRET), null);
  assert.equal(verifySessionToken("a.b.c", SECRET), null);
  const token = signSessionToken({ userId: "user-1", role: "STUDENT" }, SECRET, 60);
  assert.equal(verifySessionToken(`${token}.extra`, SECRET), null);
});

test("extractSessionToken prefers Authorization bearer over cookie", () => {
  const cookieToken = signSessionToken({ userId: "cookie-user", role: "STUDENT" }, SECRET, 60);
  const bearerToken = signSessionToken({ userId: "bearer-user", role: "ADMIN" }, SECRET, 60);
  const extracted = extractSessionToken(
    { authorization: `Bearer ${bearerToken}` },
    { [SESSION_COOKIE_NAME]: cookieToken }
  );
  assert.ok(extracted);
  assert.equal(verifySessionToken(extracted, SECRET)?.userId, "bearer-user");

  const cookieOnly = extractSessionToken({}, { [SESSION_COOKIE_NAME]: cookieToken });
  assert.equal(verifySessionToken(cookieOnly!, SECRET)?.userId, "cookie-user");

  assert.equal(extractSessionToken({}, {}), null);
  assert.equal(extractSessionToken({ authorization: "Bearer" }, {}), null);
});

test("ensureAuthenticated throws unified UNAUTHORIZED for missing users", () => {
  assert.throws(() => ensureAuthenticated(null), (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 401);
    assert.equal(error.code, "UNAUTHORIZED");
    return true;
  });
});

test("ensureAuthenticated passes through existing users", () => {
  const user = { id: "u1", role: "STUDENT" };
  assert.equal(ensureAuthenticated(user), user);
});

test("ensureRole enforces the allowed role list", () => {
  const student = { id: "u1", role: "STUDENT" };
  assert.throws(() => ensureRole(student, ["ADMIN"]), (error: unknown) => {
    assert.ok(error instanceof AppError);
    assert.equal(error.statusCode, 403);
    assert.equal(error.code, "FORBIDDEN");
    assert.deepEqual((error.details as { requiredRoles: string[] }).requiredRoles, ["ADMIN"]);
    return true;
  });

  ensureRole(student, ["STUDENT", "INSTRUCTOR", "ADMIN"]);
  ensureRole({ id: "u2", role: "ADMIN" }, ["ADMIN"]);
  ensureRole({ id: "u3", role: "INSTRUCTOR" }, ["INSTRUCTOR", "ADMIN"]);
});
