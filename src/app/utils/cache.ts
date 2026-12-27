import { redis } from "../lib/redis";
import { logger } from "./logger";

const inflight = new Map<string, Promise<unknown>>();

/**
 * Read-through Redis cache. Concurrent misses for one key share a single loader call
 * (no thundering herd) and a Redis outage degrades to a direct DB read instead of failing.
 */
export async function cached<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
  try {
    const hit = await redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
  } catch (err) {
    logger.warn(`cache read failed for ${key}`, err);
  }
  const pending = inflight.get(key);
  if (pending) return pending as Promise<T>;

  const promise = (async () => {
    const value = await loader();
    try {
      await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
    } catch (err) {
      logger.warn(`cache write failed for ${key}`, err);
    }
    return value;
  })().finally(() => inflight.delete(key));

  inflight.set(key, promise);
  return promise;
}

export const invalidateCache = async (...keys: string[]): Promise<void> => {
  if (!keys.length) return;
  try {
    await redis.del(...keys);
  } catch (err) {
    logger.warn(`cache invalidation failed for ${keys.join(",")}`, err);
  }
};

export const CACHE_KEYS = {
  emergencyTypes: "cache:emergency-types",
  hospitalsOpen: "cache:hospitals:open",
  dashboardStats: "cache:dashboard:stats",
  stations: "cache:stations",
  settings: "cache:settings",
  templates: "cache:notification-templates",
} as const;
