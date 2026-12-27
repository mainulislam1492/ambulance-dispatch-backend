import Redis from "ioredis";
import { config } from "../config";
import { logger } from "../utils/logger";

export const redis = new Redis(config.redisUrl, {
  maxRetriesPerRequest: 2,
  enableReadyCheck: true,
});

redis.on("error", (err) => logger.error("Redis error", err));

/** Resolves once the connection is usable (the client connects on import; rate-limit stores issue commands immediately). */
export const waitForRedis = (timeoutMs = 10_000): Promise<void> =>
  new Promise((resolve, reject) => {
    if (redis.status === "ready") return resolve();
    const timer = setTimeout(() => reject(new Error("Redis connection timed out")), timeoutMs);
    redis.once("ready", () => {
      clearTimeout(timer);
      resolve();
    });
  });
