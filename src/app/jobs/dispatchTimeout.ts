import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { logger } from "../utils/logger";
import { getSettings } from "../module/admin/settings.service";
import { autoDispatch, rejectDispatch } from "../module/dispatch/dispatch.service";
import { reconcilePendingPayments } from "../module/payment/payment.service";

const INTERVAL_MS = 30_000;
const LOCK_KEY = "lock:dispatch-maintenance";
let running = false;
let tick = 0;
let timer: NodeJS.Timeout | null = null;

const inChunks = async <T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) => {
  for (let i = 0; i < items.length; i += size) await Promise.allSettled(items.slice(i, i + size).map(fn));
};

/**
 * Periodic maintenance (spec 11.3 / 11.4):
 *  1. PENDING dispatches older than the configured timeout are treated as rejected and re-matched
 *  2. QUEUED requests are swept so none can be stranded by a missed "ambulance freed" event
 *  3. every 4th run, interrupted bKash payments are reconciled with the gateway
 * A Redis lock makes it safe to run several app instances; every step is also idempotent on its own.
 */
export const runDispatchMaintenance = async (): Promise<void> => {
  if (running) return;
  running = true;
  try {
    const locked = await redis.set(LOCK_KEY, "1", "EX", 25, "NX");
    if (!locked) return;

    const settings = await getSettings();
    const cutoff = new Date(Date.now() - settings.dispatchTimeoutSeconds * 1000);

    // Served by the partial index on dispatches(assignedAt) WHERE status = 'PENDING'.
    const stale = await prisma.dispatch.findMany({
      where: { status: "PENDING", assignedAt: { lt: cutoff } },
      orderBy: { assignedAt: "asc" },
      take: 100,
      select: { id: true },
    });
    await inChunks(stale, 10, (d) =>
      rejectDispatch({ dispatchId: d.id, reason: "Driver did not respond in time", outcome: "TIMEOUT", actorId: null }),
    );

    // Skip the sweep entirely (one cheap COUNT) when there is nobody to dispatch.
    if ((await prisma.ambulance.count({ where: { status: "AVAILABLE" } })) > 0) {
      const queued = await prisma.emergencyRequest.findMany({
        where: { status: "QUEUED" },
        orderBy: [{ priorityScore: "desc" }, { createdAt: "asc" }],
        take: 20,
        select: { id: true },
      });
      for (const q of queued) {
        try {
          await autoDispatch(q.id, null, settings);
        } catch (err) {
          logger.warn(`queue sweep: request ${q.id} not assigned`, err);
        }
      }
    }

    if (++tick % 4 === 0) await reconcilePendingPayments();
  } catch (err) {
    logger.error("dispatch maintenance failed", err);
  } finally {
    running = false;
  }
};

export const startDispatchJobs = () => {
  if (timer) return;
  timer = setInterval(() => void runDispatchMaintenance(), INTERVAL_MS);
  logger.info(`dispatch maintenance job started (every ${INTERVAL_MS / 1000}s)`);
};

export const stopDispatchJobs = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
