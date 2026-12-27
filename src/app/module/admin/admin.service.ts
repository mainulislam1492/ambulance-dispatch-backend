import bcrypt from "bcryptjs";
import { Prisma, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { auditAsync, writeAudit } from "../../utils/audit";
import { CACHE_KEYS, cached, invalidateCache } from "../../utils/cache";
import { buildMeta, paginate } from "../../utils/pagination";
import { revokeAllRefreshTokens, userSelect } from "../auth/auth.service";
import { DEFAULT_TEMPLATES } from "../notification/notification.service";

// ======================= Dashboard (cached 30 s) =======================
export const dashboard = () =>
  cached(CACHE_KEYS.dashboardStats, 30, async () => {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const startOfDay = new Date(); startOfDay.setUTCHours(0, 0, 0, 0);
    // Four independent queries, run in parallel.
    const [byStatus, ambulances, avg, today] = await Promise.all([
      prisma.emergencyRequest.groupBy({ by: ["status"], where: { status: { in: ["REQUESTED", "QUEUED", "ASSIGNED", "EN_ROUTE", "ARRIVED", "PICKED_UP", "AT_HOSPITAL"] } }, _count: { _all: true } }),
      prisma.ambulance.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.$queryRaw<{ avg: number | null }[]>`
        SELECT AVG(EXTRACT(EPOCH FROM (fa.at - r."createdAt")))::float8 AS avg
        FROM emergency_requests r
        JOIN (SELECT "requestId", MIN("assignedAt") AS at FROM dispatches WHERE "assignedAt" >= ${since} GROUP BY "requestId") fa
          ON fa."requestId" = r.id
        WHERE r."createdAt" >= ${since}`,
      prisma.emergencyRequest.count({ where: { createdAt: { gte: startOfDay } } }),
    ]);
    const active = Object.fromEntries(byStatus.map((s) => [s.status, s._count._all]));
    const amb = Object.fromEntries(ambulances.map((a) => [a.status, a._count._all]));
    return {
      activeIncidents: Object.values(active).reduce((a, b) => a + b, 0),
      incidentsByStatus: active,
      ambulances: { available: amb.AVAILABLE ?? 0, busy: amb.BUSY ?? 0, offline: amb.OFFLINE ?? 0 },
      avgResponseSeconds: avg[0]?.avg != null ? Math.round(avg[0].avg) : null,
      requestsToday: today,
      generatedAt: new Date().toISOString(),
    };
  });

// ======================= Users =======================
export const listUsers = async (q: { page: number; limit: number; role?: Role; status?: "ACTIVE" | "BLOCKED"; q?: string }) => {
  const where: Prisma.UserWhereInput = {
    role: q.role, status: q.status,
    ...(q.q ? { OR: [{ email: { contains: q.q, mode: "insensitive" } }, { name: { contains: q.q, mode: "insensitive" } }] } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.user.findMany({ where, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.limit), select: userSelect }),
    prisma.user.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
};

export const createUser = async (input: { name: string; email: string; phone?: string; password: string; role: "DISPATCHER" | "ADMIN" }, actorId: string) => {
  const passwordHash = await bcrypt.hash(input.password, config.bcryptSaltRounds);
  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, phone: input.phone, passwordHash, role: input.role },
    select: userSelect,
  });
  auditAsync({ actorId, action: "USER_CREATE", entity: "User", entityId: user.id, metadata: { role: input.role } });
  return user;
};

export const setUserStatus = async (id: string, status: "ACTIVE" | "BLOCKED", actorId: string) => {
  if (id === actorId) throw new ApiError(409, "You cannot change your own status");
  const user = await prisma.$transaction(async (tx) => {
    const u = await tx.user.update({ where: { id }, data: { status }, select: userSelect }); // P2025 -> 404
    if (status === "BLOCKED" && u.role === "DRIVER") {
      // A suspended driver must not receive new dispatches (a live one is left for the dispatcher to reassign).
      await tx.ambulance.updateMany({ where: { driver: { userId: id }, status: "AVAILABLE" }, data: { status: "OFFLINE" } });
    }
    await writeAudit(tx, { actorId, action: `USER_${status}`, entity: "User", entityId: id });
    return u;
  });
  if (status === "BLOCKED") await revokeAllRefreshTokens(id);
  return user;
};

export const setUserRole = async (id: string, role: "PATIENT" | "DISPATCHER" | "ADMIN", actorId: string) => {
  if (id === actorId) throw new ApiError(409, "You cannot change your own role");
  const user = await prisma.$transaction(async (tx) => {
    const current = await tx.user.findUnique({ where: { id }, select: { role: true } });
    if (!current) throw new ApiError(404, "User not found");
    if (current.role === "DRIVER" || current.role === "HOSPITAL") {
      throw new ApiError(409, "Driver and hospital accounts are managed through /drivers and /hospitals");
    }
    const u = await tx.user.update({ where: { id }, data: { role }, select: userSelect });
    await writeAudit(tx, { actorId, action: "USER_ROLE_CHANGE", entity: "User", entityId: id, metadata: { from: current.role, to: role } });
    return u;
  });
  await revokeAllRefreshTokens(id); // the access token's role claim is also rejected by the per-request DB check
  return user;
};

// ======================= Emergency types =======================
const typeSelect = { id: true, name: true, defaultPriority: true, requiredAmbulanceType: true, requiredSpecialty: true, isActive: true } as const;

export const listTypes = () => prisma.emergencyType.findMany({ orderBy: { name: "asc" }, select: typeSelect });

export const createType = async (data: Prisma.EmergencyTypeUncheckedCreateInput, actorId: string) => {
  const t = await prisma.emergencyType.create({ data, select: typeSelect });
  await invalidateCache(CACHE_KEYS.emergencyTypes);
  auditAsync({ actorId, action: "EMERGENCY_TYPE_CREATE", entity: "EmergencyType", entityId: t.id });
  return t;
};
export const updateType = async (id: string, data: Prisma.EmergencyTypeUncheckedUpdateInput, actorId: string) => {
  const t = await prisma.emergencyType.update({ where: { id }, data, select: typeSelect });
  await invalidateCache(CACHE_KEYS.emergencyTypes);
  auditAsync({ actorId, action: "EMERGENCY_TYPE_UPDATE", entity: "EmergencyType", entityId: id, metadata: data as Prisma.InputJsonValue });
  return t;
};
export const deleteType = async (id: string, actorId: string) => {
  try {
    await prisma.emergencyType.delete({ where: { id } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
      throw new ApiError(409, "This type is used by existing requests. Deactivate it instead (isActive: false).");
    }
    throw err;
  }
  await invalidateCache(CACHE_KEYS.emergencyTypes);
  auditAsync({ actorId, action: "EMERGENCY_TYPE_DELETE", entity: "EmergencyType", entityId: id });
};

// ======================= Notification templates =======================
export const listTemplates = async () => {
  const overrides = await prisma.notificationTemplate.findMany();
  const map = new Map(overrides.map((o) => [o.key, o]));
  return Object.entries(DEFAULT_TEMPLATES).map(([key, def]) => ({
    key, title: map.get(key)?.title ?? def.title, body: map.get(key)?.body ?? def.body, customised: map.has(key),
  }));
};
export const upsertTemplate = async (key: string, data: { title: string; body: string }, actorId: string) => {
  const t = await prisma.notificationTemplate.upsert({ where: { key }, create: { key, ...data }, update: data });
  await invalidateCache(CACHE_KEYS.templates);
  auditAsync({ actorId, action: "TEMPLATE_UPSERT", entity: "NotificationTemplate", entityId: key });
  return t;
};
export const resetTemplate = async (key: string, actorId: string) => {
  await prisma.notificationTemplate.deleteMany({ where: { key } });
  await invalidateCache(CACHE_KEYS.templates);
  auditAsync({ actorId, action: "TEMPLATE_RESET", entity: "NotificationTemplate", entityId: key });
};

// ======================= Audit logs & payments =======================
export const listAuditLogs = async (q: { page: number; limit: number; actorId?: string; action?: string; entity?: string; entityId?: string; from?: Date; to?: Date }) => {
  const where: Prisma.AuditLogWhereInput = {
    actorId: q.actorId, action: q.action, entity: q.entity, entityId: q.entityId,
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.limit) }),
    prisma.auditLog.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
};

export const listPayments = async (q: { page: number; limit: number; status?: "PENDING" | "PAID" | "FAILED" | "CANCELLED" }) => {
  const where: Prisma.PaymentWhereInput = { status: q.status };
  const [items, total] = await prisma.$transaction([
    prisma.payment.findMany({
      where, orderBy: { createdAt: "desc" }, ...paginate(q.page, q.limit),
      select: { id: true, amount: true, currency: true, method: true, status: true, trxId: true, merchantInvoiceNumber: true, createdAt: true, request: { select: { trackingCode: true } } },
    }),
    prisma.payment.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
};

// ======================= Reports (aggregation happens in PostgreSQL) =======================
interface Range { from: Date; to: Date }

export const responseTimes = async ({ from, to }: Range) => {
  const rows = await prisma.$queryRaw<{ requests: number; avg_dispatch: number | null; avg_arrival: number | null }[]>`
    WITH fa AS (
      SELECT "requestId", MIN("assignedAt") AS at FROM dispatches
      WHERE "assignedAt" >= ${from} AND "assignedAt" < ${to} GROUP BY "requestId"
    ), ar AS (
      SELECT "requestId", MIN("createdAt") AS at FROM status_history
      WHERE "toStatus" = 'ARRIVED' AND "createdAt" >= ${from} GROUP BY "requestId"
    )
    SELECT COUNT(*)::int AS requests,
           AVG(EXTRACT(EPOCH FROM (fa.at - r."createdAt")))::float8 AS avg_dispatch,
           AVG(EXTRACT(EPOCH FROM (ar.at - fa.at)))::float8 AS avg_arrival
    FROM emergency_requests r
    JOIN fa ON fa."requestId" = r.id
    LEFT JOIN ar ON ar."requestId" = r.id
    WHERE r."createdAt" >= ${from} AND r."createdAt" < ${to}`;
  const r = rows[0];
  return {
    from, to, requests: r?.requests ?? 0,
    avgRequestToDispatchSeconds: r?.avg_dispatch != null ? Math.round(r.avg_dispatch) : null,
    avgDispatchToArrivalSeconds: r?.avg_arrival != null ? Math.round(r.avg_arrival) : null,
  };
};

export const tripsReport = async ({ from, to, granularity }: Range & { granularity: string }) => {
  const rows = await prisma.$queryRaw<{ period: Date; trips: number }[]>`
    SELECT date_trunc(${granularity}::text, "completedAt") AS period, COUNT(*)::int AS trips
    FROM emergency_requests
    WHERE status = 'COMPLETED' AND "completedAt" >= ${from} AND "completedAt" < ${to}
    GROUP BY 1 ORDER BY 1`;
  return { from, to, granularity, series: rows };
};

export const ambulanceUtilization = async ({ from, to }: Range) => {
  const windowSeconds = (to.getTime() - from.getTime()) / 1000;
  const now = new Date();
  const rows = await prisma.$queryRaw<{ id: string; plateNumber: string; type: string; busy_seconds: number }[]>`
    SELECT a.id, a."plateNumber", a.type::text AS type,
      COALESCE(SUM(GREATEST(0, EXTRACT(EPOCH FROM (
        LEAST(COALESCE(d."endedAt", ${now}), ${to}) - GREATEST(d."assignedAt", ${from})
      )))), 0)::float8 AS busy_seconds
    FROM ambulances a
    LEFT JOIN dispatches d ON d."ambulanceId" = a.id
      AND d."assignedAt" < ${to} AND COALESCE(d."endedAt", ${now}) > ${from}
    GROUP BY a.id
    ORDER BY busy_seconds DESC`;
  return {
    from, to,
    ambulances: rows.map((r) => {
      const busy = Math.min(Math.round(r.busy_seconds), windowSeconds);
      return { id: r.id, plateNumber: r.plateNumber, type: r.type, busySeconds: busy, idleSeconds: Math.round(windowSeconds - busy), utilizationPercent: Math.round((busy / windowSeconds) * 1000) / 10 };
    }),
  };
};

export const hospitalLoad = async ({ from, to }: Range) => {
  const rows = await prisma.$queryRaw<{ id: string; name: string; availableBeds: number; icuBeds: number; patients: number }[]>`
    SELECT h.id, h.name, h."availableBeds", h."icuBeds", COUNT(d.id)::int AS patients
    FROM hospitals h
    LEFT JOIN dispatches d ON d."hospitalId" = h.id AND d."assignedAt" >= ${from} AND d."assignedAt" < ${to}
      AND d.status IN ('ACCEPTED', 'ACTIVE', 'DONE')
    GROUP BY h.id
    ORDER BY patients DESC, h.name`;
  return { from, to, hospitals: rows };
};

export const cancellationReport = async ({ from, to }: Range) => {
  const [r] = await prisma.$queryRaw<{ total: number; cancelled: number; false_alarms: number }[]>`
    SELECT COUNT(*)::int AS total,
           (COUNT(*) FILTER (WHERE status = 'CANCELLED'))::int AS cancelled,
           (COUNT(*) FILTER (WHERE "isFalseAlarm"))::int AS false_alarms
    FROM emergency_requests WHERE "createdAt" >= ${from} AND "createdAt" < ${to}`;
  const pct = (n: number) => (r.total ? Math.round((n / r.total) * 1000) / 10 : 0);
  return { from, to, total: r.total, cancelled: r.cancelled, falseAlarms: r.false_alarms, cancellationRatePercent: pct(r.cancelled), falseAlarmRatePercent: pct(r.false_alarms) };
};
