import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Minimal .env loader (no external dependency).
 * Existing process.env values always win, so runtime overrides still work.
 */
function loadDotenvIntoProcessEnv(): void {
  const candidates = [path.resolve(process.cwd(), ".env"), path.resolve(process.cwd(), "../../.env")];
  for (const file of candidates) {
    try {
      const raw = readFileSync(file, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const eq = trimmed.indexOf("=");
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let value = trimmed.slice(eq + 1).trim();
        if (
          (value.startsWith('"') && value.endsWith('"')) ||
          (value.startsWith("'") && value.endsWith("'"))
        ) {
          value = value.slice(1, -1);
        }
        if (process.env[key] === undefined) {
          process.env[key] = value;
        }
      }
    } catch {
      // file missing -> ignore
    }
  }
}

export interface ApiEnv {
  nodeEnv: string;
  port: number;
  host: string;
  appBaseUrl: string;
  apiBaseUrl: string;
  corsOrigin: string;
  redisUrl: string;

  storageDriver: "s3" | "local";
  localStorageDir: string;
  uploadsDir: string;
  s3: {
    endpoint: string;
    region: string;
    accessKey: string;
    secretKey: string;
    bucket: string;
    forcePathStyle: boolean;
  };

  sessionSecret: string;
  mediaSigningSecret: string;
  sessionTtlSeconds: number;
  mediaTokenTtlSeconds: number;

  authMode: "mock" | "oidc";
  oidc: {
    issuerUrl: string;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    postLogoutRedirectUri: string;
    scopes: string;
  };

  iam: {
    baseUrl: string;
    audience: string;
    machineClientId: string;
    machineClientSecret: string;
  };
}

function str(key: string, fallback: string): string {
  const value = process.env[key];
  return value === undefined || value === "" ? fallback : value;
}

function int(key: string, fallback: number): number {
  const raw = process.env[key];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadEnv(): ApiEnv {
  loadDotenvIntoProcessEnv();

  const authMode = str("AUTH_MODE", "mock");
  if (authMode !== "mock" && authMode !== "oidc") {
    throw new Error(`Invalid AUTH_MODE "${authMode}" (expected "mock" or "oidc")`);
  }
  const storageDriver = str("STORAGE_DRIVER", "local");
  if (storageDriver !== "s3" && storageDriver !== "local") {
    throw new Error(`Invalid STORAGE_DRIVER "${storageDriver}" (expected "s3" or "local")`);
  }
  const nodeEnv = str("NODE_ENV", "development");

  return {
    nodeEnv,
    port: int("API_PORT", 4000),
    host: str("API_HOST", "0.0.0.0"),
    appBaseUrl: str("APP_BASE_URL", "http://localhost:3000").replace(/\/+$/, ""),
    apiBaseUrl: str("API_BASE_URL", "http://localhost:4000").replace(/\/+$/, ""),
    corsOrigin: str("CORS_ORIGIN", "http://localhost:3000"),
    redisUrl: str("REDIS_URL", "redis://localhost:6379"),

    storageDriver,
    localStorageDir: str("LOCAL_STORAGE_DIR", "./.local-storage"),
    uploadsDir: str("UPLOADS_DIR", "./.uploads"),
    s3: {
      endpoint: str("S3_ENDPOINT", "http://localhost:9000"),
      region: str("S3_REGION", "us-east-1"),
      accessKey: str("S3_ACCESS_KEY", "minioadmin"),
      secretKey: str("S3_SECRET_KEY", "minioadmin"),
      bucket: str("S3_BUCKET", "class-platform-media"),
      forcePathStyle: str("S3_FORCE_PATH_STYLE", "true") === "true"
    },

    sessionSecret: str("SESSION_SECRET", "dev-change-me-at-least-32-chars-session-secret"),
    mediaSigningSecret: str("MEDIA_SIGNING_SECRET", "dev-change-me-at-least-32-chars-media-secret"),
    sessionTtlSeconds: int("SESSION_TTL_SECONDS", 604800),
    mediaTokenTtlSeconds: int("MEDIA_TOKEN_TTL_SECONDS", 6 * 3600),

    authMode,
    oidc: {
      issuerUrl: str("OIDC_ISSUER_URL", "").replace(/\/+$/, ""),
      clientId: str("OIDC_CLIENT_ID", ""),
      clientSecret: str("OIDC_CLIENT_SECRET", ""),
      redirectUri: str("OIDC_REDIRECT_URI", "http://localhost:4000/api/auth/oidc/callback"),
      postLogoutRedirectUri: str("OIDC_POST_LOGOUT_REDIRECT_URI", "http://localhost:3000"),
      scopes: str("OIDC_SCOPES", "openid profile email")
    },

    iam: {
      baseUrl: str("IAM_API_BASE_URL", "https://iam.itouc.cn/api/v1").replace(/\/+$/, ""),
      audience: str("IAM_API_AUDIENCE", "iam-api"),
      machineClientId: str("IAM_MACHINE_CLIENT_ID", ""),
      machineClientSecret: str("IAM_MACHINE_CLIENT_SECRET", "")
    }
  };
}
