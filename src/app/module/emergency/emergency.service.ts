import { createHash } from "node:crypto";
import { EmergencyStatus, Prisma, Priority, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { ApiError } from "../../utils/ApiError";
import { writeAudit } from "../../utils/audit";
import { CACHE_KEYS, cached, invalidateCache } from "../../utils/cache";
import { logger } from "../../utils/logger";
import { buildMeta, paginate } from "../../utils/pagination";
import { ACTIVE_STATUSES } from "../../utils/statusMachine";
import { getSettings } from "../admin/settings.service";
import { LIVE_DISPATCH, TX_OPTIONS } from "../dispatch/dispatch.constants";
import { autoDispatch, endLiveDispatchTx, onAmbulanceFreed } from "../dispatch/dispatch.service";
import { notify } from "../notification/notification.service";
import { computePriority, generateTrackingCode, priorityScore, PUBLIC_STATUS_LABEL } from "./emergency.helpers";
import { transitionStatus } from "./transition.service";

const IDEM_TTL = 24 * 3600;
const DUPLICATE_WINDOW_MS = 2 * 60 * 1000;

const createdSelect = { id: true, trackingCode: true, status: true, priority: true, createdAt: true } as const;

// ---------------- Emergency type catalogue (cached 1 h) ----------------
export const getEmergencyTypes = () =>
  cached(CACHE_KEYS.emergencyTypes, 3600, () =>
    prisma.emergencyType.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, defaultPriority: true, requiredAmbulanceType: true, requiredSpecialty: true },
    }),
  );

// ---------------- Create (idempotent) ----------------
const findByIdempotency = async (scopedKey: string) => {
  try {
    const id = await redis.get(`idem:${scopedKey}`);
    if (id) {
      const hit = await prisma.emergencyRequest.findUnique({ where: { id }, select: createdSelect });
      if (hit) return hit;
    }
  } catch (err) {
    logger.warn("idempotency cache read failed", err);
  }
  // The unique DB column is the source of truth if Redis is cold or down.
  return prisma.emergencyRequest.findUnique({ where: { idempotencyKey: scopedKey }, select: createdSelect });
};

const toCreated = (r: { trackingCode: string; status: EmergencyStatus; priority: Priority; createdAt: Date }, duplicate: boolean) => ({
  trackingCode: r.trackingCode, status: r.status, priority: r.priority, createdAt: r.createdAt, duplicate,
});

export interface CreateEmergencyInput {
  callerName: string;
  callerPhone: string;
  emergencyTypeId: string;
  patientCount: number;
  notes?: string;
  latitude: number;
  longitude: number;
  address?: string;
}

export async function createEmergency(input: CreateEmergencyInput, idempotencyKey: string | undefined, user?: { userId: string; role: Role }) {
  // Scoped by phone so one caller's key can never return another caller's request.
  const scopedKey = idempotencyKey ? createHash("sha256").update(`${input.callerPhone}:${idempotencyKey}`).digest("hex") : null;

  if (scopedKey) {
    const existing = await findByIdempotency(scopedKey);
    if (existing) return toCreated(existing, true);
  }

  // Fallback duplicate guard: same phone + same type within 2 minutes (uses the (callerPhone, createdAt) index).
  const recent = await prisma.emergencyRequest.findFirst({
    where: {
      callerPhone: input.callerPhone,
      emergencyTypeId: input.emergencyTypeId,
      createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
      status: { notIn: ["CANCELLED", "COMPLETED"] },
    },
    orderBy: { createdAt: "desc" },
    select: createdSelect,
  });
  if (recent) return toCreated(recent, true);

  const type = (await getEmergencyTypes()).find((t) => t.id === input.emergencyTypeId);
  if (!type) throw new ApiError(400, "Unknown or inactive emergency type");
  const { priority, priorityScore: score } = computePriority(type.defaultPriority, input.patientCount);

  let created: Awaited<ReturnType<typeof insert>> | null = null;
  const insert = (trackingCode: string) =>
    prisma.emergencyRequest.create({
      data: {
        trackingCode,
        callerUserId: user?.role === Role.PATIENT ? user.userId : null,
        callerName: input.callerName,
        callerPhone: input.callerPhone,
        emergencyTypeId: input.emergencyTypeId,
        patientCount: input.patientCount,
        notes: input.notes,
        latitude: input.latitude,
        longitude: input.longitude,
        address: input.address,
        priority,
        priorityScore: score,
        idempotencyKey: scopedKey,
        // The first history row is created in the same INSERT statement batch.
        statusHistory: { create: { fromStatus: null, toStatus: "REQUESTED", changedById: user?.userId ?? null, reason: "Request created" } },
      },
      select: createdSelect,
    });

  for (let attempt = 0; attempt < 4 && !created; attempt++) {
    try {
      created = await insert(generateTrackingCode());
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
      // Either a concurrent double-tap with the same idempotency key won, or a tracking-code collision.
      if (scopedKey) {
        const winner = await findByIdempotency(scopedKey);
        if (winner) return toCreated(winner, true);
      }
    }
  }
  if (!created) throw new ApiError(500, "Could not allocate a tracking code");

  if (scopedKey) redis.set(`idem:${scopedKey}`, created.id, "EX", IDEM_TTL).catch((e) => logger.warn("idempotency cache write failed", e));
  void notify([{ userId: user?.role === Role.PATIENT ? user.userId : null, requestId: created.id, template: "REQUEST_RECEIVED", vars: { trackingCode: created.trackingCode } }]);

  // Auto-dispatch so the response already carries the real status (ASSIGNED / QUEUED).
  let status: EmergencyStatus = created.status;
  try {
    const settings = await getSettings();
    if (settings.autoAssignEnabled) {
      const result = await autoDispatch(created.id, null, settings);
      status = result.outcome === "ASSIGNED" ? "ASSIGNED" : result.outcome === "QUEUED" ? "QUEUED" : status;
    }
  } catch (err) {
    logger.error(`auto-dispatch failed for ${created.trackingCode}`, err); // the request exists; dispatchers can assign manually
  }
  return toCreated({ ...created, status }, false);
}

// ---------------- Public tracking ----------------
export async function trackByCode(trackingCode: string) {
  const r = await prisma.emergencyRequest.findUnique({
    where: { trackingCode },
    select: {
      trackingCode: true, status: true, priority: true, patientCount: true, address: true, createdAt: true, completedAt: true,
      feeAmount: true, emergencyType: { select: { name: true } },
      statusHistory: { orderBy: { createdAt: "asc" }, select: { fromStatus: true, toStatus: true, createdAt: true } },
      dispatches: {
        where: { status: { in: [...LIVE_DISPATCH, "DONE"] } },
        orderBy: { assignedAt: "desc" },
        take: 1,
        select: {
          status: true,
          ambulance: { select: { plateNumber: true, type: true } },
          driver: { select: { user: { select: { name: true, phone: true } } } },
          hospital: { select: { name: true, address: true } },
        },
      },
      payments: { where: { status: "PAID" }, take: 1, select: { trxId: true, createdAt: true } },
    },
  });
  if (!r) throw new ApiError(404, "No request found for this tracking code");

  const d = r.dispatches[0];
  const live = d && d.status !== "DONE";
  return {
    trackingCode: r.trackingCode,
    status: r.status,
    statusLabel: PUBLIC_STATUS_LABEL[r.status],
    priority: r.priority,
    emergencyType: r.emergencyType.name,
    patientCount: r.patientCount,
    address: r.address,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    ambulance: d ? { plateNumber: d.ambulance.plateNumber, type: d.ambulance.type } : null,
    // Driver contact is exposed only while the dispatch is live.
    driver: live ? { name: d.driver.user.name, phone: d.driver.user.phone } : null,
    hospital: d?.hospital ?? null,
    feeAmount: r.feeAmount,
    paid: r.payments.length > 0,
    timeline: r.statusHistory,
  };
}

// ---------------- Cancel ----------------
export async function cancelRequest(
  where: { trackingCode: string } | { id: string },
  actor: { userId: string | null },
  input: { reason: string; isFalseAlarm?: boolean },
) {
  const out = await prisma.$transaction(async (tx) => {
    const r = await tx.emergencyRequest.findUnique({ where, select: { id: true, status: true, trackingCode: true } });
    if (!r) throw new ApiError(404, "Emergency request not found");
    if (r.status === "CANCELLED") return { already: true as const, r };

    await transitionStatus(tx, {
      requestId: r.id, from: r.status, to: "CANCELLED", actorId: actor.userId, reason: input.reason,
      data: { cancelReason: input.reason, isFalseAlarm: input.isFalseAlarm ?? false },
    });
    const ended = await endLiveDispatchTx(tx, r.id, `Request cancelled: ${input.reason}`);
    await writeAudit(tx, { actorId: actor.userId, action: "REQUEST_CANCELLED", entity: "EmergencyRequest", entityId: r.id, metadata: { reason: input.reason, isFalseAlarm: input.isFalseAlarm ?? false } });
    return { already: false as const, r, ended };
  }, TX_OPTIONS);

  if (!out.already && out.ended) {
    void notify([{ userId: out.ended.driver.userId, requestId: out.r.id, template: "REQUEST_CANCELLED_DRIVER", vars: { trackingCode: out.r.trackingCode } }]);
    if (out.ended.hospitalId) await invalidateCache(CACHE_KEYS.hospitalsOpen);
    onAmbulanceFreed(out.ended.ambulanceId);
  }
  return { trackingCode: out.r.trackingCode, status: "CANCELLED" as const };
}

// ---------------- Dispatcher / admin reads ----------------
export async function listEmergencies(q: {
  page: number; limit: number; status?: EmergencyStatus[]; priority?: Priority[]; from?: Date; to?: Date;
}, role: Role) {
  const where: Prisma.EmergencyRequestWhereInput = {
    // Dispatchers default to the live board; admins default to full history.
    ...(q.status ? { status: { in: q.status } } : role === Role.DISPATCHER ? { status: { in: [...ACTIVE_STATUSES] } } : {}),
    ...(q.priority ? { priority: { in: q.priority } } : {}),
    ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
  };
  const [items, total] = await prisma.$transaction([
    prisma.emergencyRequest.findMany({
      where,
      // Matches the (status, priorityScore DESC, createdAt) index.
      orderBy: [{ priorityScore: "desc" }, { createdAt: "asc" }],
      ...paginate(q.page, q.limit),
      select: {
        id: true, trackingCode: true, status: true, priority: true, priorityScore: true, patientCount: true,
        callerName: true, callerPhone: true, address: true, latitude: true, longitude: true, notes: true, createdAt: true,
        emergencyType: { select: { id: true, name: true, requiredAmbulanceType: true } },
      },
    }),
    prisma.emergencyRequest.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
}

export async function getEmergencyDetail(id: string) {
  const r = await prisma.emergencyRequest.findUnique({
    where: { id },
    select: {
      id: true, trackingCode: true, status: true, priority: true, priorityScore: true, patientCount: true, notes: true,
      callerName: true, callerPhone: true, callerUserId: true, address: true, latitude: true, longitude: true,
      cancelReason: true, isFalseAlarm: true, feeAmount: true, distanceKm: true, rating: true, feedback: true,
      createdAt: true, completedAt: true,
      emergencyType: { select: { id: true, name: true, requiredAmbulanceType: true, requiredSpecialty: true } },
      statusHistory: { orderBy: { createdAt: "asc" }, select: { id: true, fromStatus: true, toStatus: true, changedById: true, reason: true, createdAt: true } },
      dispatches: {
        orderBy: { assignedAt: "asc" },
        select: {
          id: true, status: true, assignedAt: true, respondedAt: true, endedAt: true, distanceKm: true, rejectReason: true,
          ambulance: { select: { id: true, plateNumber: true, type: true } },
          driver: { select: { id: true, user: { select: { name: true, phone: true } } } },
          hospital: { select: { id: true, name: true } },
        },
      },
      payments: { orderBy: { createdAt: "desc" }, select: { id: true, amount: true, status: true, trxId: true, createdAt: true } },
    },
  });
  if (!r) throw new ApiError(404, "Emergency request not found");
  return r;
}

export async function overridePriority(id: string, actorId: string, priority: Priority, reason: string) {
  return prisma.$transaction(async (tx) => {
    const r = await tx.emergencyRequest.findUnique({ where: { id }, select: { priority: true, status: true } });
    if (!r) throw new ApiError(404, "Emergency request not found");
    const res = await tx.emergencyRequest.updateMany({
      where: { id, status: { in: [...ACTIVE_STATUSES] } },
      data: { priority, priorityScore: priorityScore(priority) },
    });
    if (res.count === 0) throw new ApiError(409, `Cannot change priority of a ${r.status} request`);
    await writeAudit(tx, { actorId, action: "PRIORITY_OVERRIDE", entity: "EmergencyRequest", entityId: id, metadata: { from: r.priority, to: priority, reason } });
    return { id, priority, priorityScore: priorityScore(priority) };
  }, TX_OPTIONS);
}

// ---------------- Patient ----------------
export async function myHistory(userId: string, page: number, limit: number) {
  const where = { callerUserId: userId };
  const [items, total] = await prisma.$transaction([
    prisma.emergencyRequest.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...paginate(page, limit),
      select: {
        id: true, trackingCode: true, status: true, priority: true, patientCount: true, address: true, createdAt: true,
        completedAt: true, feeAmount: true, distanceKm: true, rating: true, feedback: true,
        emergencyType: { select: { name: true } },
        statusHistory: { orderBy: { createdAt: "asc" }, select: { toStatus: true, createdAt: true } },
        dispatches: {
          where: { status: { in: [...LIVE_DISPATCH, "DONE"] } },
          orderBy: { assignedAt: "desc" }, take: 1,
          select: { ambulance: { select: { plateNumber: true } }, hospital: { select: { name: true } } },
        },
        payments: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, amount: true, trxId: true } },
      },
    }),
    prisma.emergencyRequest.count({ where }),
  ]);
  return { items, meta: buildMeta(page, limit, total) };
}

export async function submitFeedback(id: string, userId: string, rating: number, feedback?: string) {
  // Ownership + state + "only once" are all part of the WHERE clause.
  const res = await prisma.emergencyRequest.updateMany({
    where: { id, callerUserId: userId, status: "COMPLETED", rating: null },
    data: { rating, feedback: feedback ?? null },
  });
  if (res.count === 0) {
    const r = await prisma.emergencyRequest.findFirst({ where: { id, callerUserId: userId }, select: { status: true, rating: true } });
    if (!r) throw new ApiError(404, "Emergency request not found");
    if (r.status !== "COMPLETED") throw new ApiError(409, "Feedback is possible after the trip is completed");
    throw new ApiError(409, "Feedback was already submitted");
  }
  return { id, rating };
}
