import { buildApp } from "./app.js";
import { loadEnv } from "./env.js";
import { prisma } from "@class-platform/db";
import { closeQueue } from "./lib/queue.js";

async function main(): Promise<void> {
  const env = loadEnv();
  const app = buildApp({ env, prisma });

  const shutdown = async (signal: string) => {
    app.log.info(`received ${signal}, shutting down`);
    await app.close().catch(() => undefined);
    await closeQueue();
    await prisma.$disconnect().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await app.listen({ port: env.port, host: env.host });
    app.log.info(`API listening on ${env.host}:${env.port} (authMode=${env.authMode})`);
  } catch (error) {
    app.log.error(error);
    process.exit(1);
  }
}

void main();
