import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { config } from "../../config";
import { CACHE_KEYS, cached, invalidateCache } from "../../utils/cache";
import { writeAudit } from "../../utils/audit";

export const settingsSchema = z.object({
  dispatchTimeoutSeconds: z.number().int().min(10).max(3600),
  autoAssignEnabled: z.boolean(),
  autoAssignMaxDistanceKm: z.number().min(1).max(500),
  baseFare: z.number().int().min(0).max(1_000_000),
  perKmRate: z.number().int().min(0).max(100_000),
});
export type Settings = z.infer<typeof settingsSchema>;

const defaults = (): Settings => ({
  dispatchTimeoutSeconds: config.dispatchTimeoutSeconds,
  autoAssignEnabled: true,
  autoAssignMaxDistanceKm: 50,
  baseFare: 500,
  perKmRate: 60,
});

/** Runtime settings = code defaults overridden by admin-edited rows. Cached for 60 s. */
export const getSettings = (): Promise<Settings> =>
  cached(CACHE_KEYS.settings, 60, async () => {
    const rows = await prisma.systemSetting.findMany();
    const merged: Record<string, unknown> = { ...defaults() };
    for (const row of rows) merged[row.key] = row.value;
    const parsed = settingsSchema.safeParse(merged);
    return parsed.success ? parsed.data : defaults();
  });

export const updateSettings = async (patch: Partial<Settings>, actorId: string): Promise<Settings> => {
  const entries = Object.entries(patch).filter(([, v]) => v !== undefined);
  await prisma.$transaction([
    ...entries.map(([key, value]) =>
      prisma.systemSetting.upsert({
        where: { key },
        create: { key, value: value as never },
        update: { value: value as never },
      }),
    ),
    writeAudit(prisma, { actorId, action: "SETTINGS_UPDATE", entity: "SystemSetting", metadata: patch as never }),
  ]);
  await invalidateCache(CACHE_KEYS.settings);
  return getSettings();
};
