import { Server } from "node:http";
import { app } from "./app";
import { config } from "./app/config";
import { startDispatchJobs, stopDispatchJobs } from "./app/jobs/dispatchTimeout";
import { prisma } from "./app/lib/prisma";
import { redis, waitForRedis } from "./app/lib/redis";
import { logger } from "./app/utils/logger";

let server: Server;

const shutdown = async (signal: string) => {
  logger.info(`${signal} received, shutting down`);
  stopDispatchJobs();
  const force = setTimeout(() => process.exit(1), 10_000);
  force.unref();
  server?.close(async () => {
    await Promise.allSettled([prisma.$disconnect(), redis.quit()]);
    process.exit(0);
  });
};

async function main() {
  await prisma.$connect();
  await waitForRedis();
  server = app.listen(config.port, () => logger.info(`API listening on :${config.port} (${config.nodeEnv})`));
  startDispatchJobs();

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("unhandledRejection", (reason) => logger.error("unhandledRejection", reason));
  process.on("uncaughtException", (err) => {
    logger.error("uncaughtException", err);
    void shutdown("uncaughtException");
  });
}

main().catch((err) => {
  logger.error("Failed to start server", err);
  process.exit(1);
});
