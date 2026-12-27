import { AmbulanceType, EmergencyStatus, Prisma, Priority, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { ApiError } from "../../utils/ApiError";
import { writeAudit } from "../../utils/audit";
import { CACHE_KEYS, invalidateCache } from "../../utils/cache";
import { haversineKm, round2 } from "../../utils/haversine";
import { logger } from "../../utils/logger";
import { assertTransition } from "../../utils/statusMachine";
import { buildMeta, paginate } from "../../utils/pagination";
import { transitionStatus } from "../emergency/transition.service";
import { notify, NotifyItem, notifyRole } from "../notification/notification.service";
import { getSettings, Settings } from "../admin/settings.service";
import { compatibleAmbulanceTypes, LIVE_DISPATCH, servableRequirements, TX_OPTIONS } from "./dispatch.constants";

type Tx = Prisma.TransactionClient;

export interface Candidate {
  ambulanceId: string;
  plateNumber: string;
  type: AmbulanceType;
  driverId: string;
  distanceKm: number;
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const isAmbulanceTaken = (e: unknown) => (e instanceof ApiError && e.code === "AMBULANCE_TAKEN") || isUniqueViolation(e);

// ======================================================================
// 11.1 Matching: ONE query. Distance, type filter and "already rejected" exclusion all run
// in PostgreSQL, so only the few nearest rows ever reach Node (no per-ambulance loops).
// ======================================================================
export const findCandidates = (p: {
  requestId: string;
  lat: number;
  lng: number;
  types: AmbulanceType[];
  limit: number;
  maxDistanceKm?: number;
}): Promise<Candidate[]> =>
  prisma.$queryRaw<Candidate[]>`
    SELECT * FROM (
      SELECT a.id AS "ambulanceId", a."plateNumber", a.type::text AS type, d.id AS "driverId",
        (6371 * 2 * asin(LEAST(1, sqrt(
          power(sin(radians(loc.lat - ${p.lat}::float8) / 2), 2) +
          cos(radians(${p.lat}::float8)) * cos(radians(loc.lat)) *
          power(sin(radians(loc.lng - ${p.lng}::float8) / 2), 2)
        )))) AS "distanceKm"
      FROM ambulances a
      JOIN drivers d ON d."ambulanceId" = a.id
      JOIN stations s ON s.id = a."stationId"
      CROSS JOIN LATERAL (
        SELECT CASE WHEN a."lastLat" IS NOT NULL AND a."lastLng" IS NOT NULL THEN a."lastLat" ELSE s.latitude END AS lat,
               CASE WHEN a."lastLat" IS NOT NULL AND a."lastLng" IS NOT NULL THEN a."lastLng" ELSE s.longitude END AS lng
      ) loc
      WHERE a.status = 'AVAILABLE'
        AND a.type::text = ANY(${p.types}::text[])
        AND NOT EXISTS (
          SELECT 1 FROM dispatches x
          WHERE x."requestId" = ${p.requestId} AND x."ambulanceId" = a.id
            AND x.status IN ('REJECTED', 'TIMEOUT', 'CANCELLED')
        )
    ) c
    WHERE c."distanceKm" <= ${p.maxDistanceKm ?? 25000}::float8
    ORDER BY c."distanceKm" ASC
    LIMIT ${p.limit}`;

export const getCandidatesForRequest = async (requestId: string, limit: number) => {
  const r = await prisma.emergencyRequest.findUnique({
    where: { id: requestId },
    select: { latitude: true, longitude: true, emergencyType: { select: { requiredAmbulanceType: true } } },
  });
  if (!r) throw new ApiError(404, "Emergency request not found");
  const rows = await findCandidates({
    requestId, lat: r.latitude, lng: r.longitude, limit,
    types: compatibleAmbulanceTypes(r.emergencyType.requiredAmbulanceType),
  });
  return rows.map((c) => ({ ...c, distanceKm: round2(Number(c.distanceKm)) }));
};

// ======================================================================
// 11.2 Transaction-safe assignment (conditional atomic updates)
// ======================================================================
interface AssignOutcome {
  dispatchId: string;
  requestId: string;
  trackingCode: string;
  callerUserId: string | null;
  priority: Priority;
  ambulanceId: string;
  plateNumber: string;
  driverUserId: string;
  distanceKm: number;
}

async function dispatchInTx(tx: Tx, requestId: string, ambulanceId: string, actorId: string | null): Promise<AssignOutcome> {
  const request = await tx.emergencyRequest.findUnique({
    where: { id: requestId },
    select: { status: true, latitude: true, longitude: true, trackingCode: true, callerUserId: true, priority: true },
  });
  if (!request) throw new ApiError(404, "Emergency request not found");
  // Fail fast (before touching the ambulance row) if the request can no longer be assigned.
  assertTransition(request.status, "ASSIGNED");

  const ambulance = await tx.ambulance.findUnique({
    where: { id: ambulanceId },
    select: {
      plateNumber: true, lastLat: true, lastLng: true,
      station: { select: { latitude: true, longitude: true } },
      driver: { select: { id: true, userId: true } },
    },
  });
  if (!ambulance) throw new ApiError(404, "Ambulance not found");
  if (!ambulance.driver) throw new ApiError(409, "Ambulance has no driver assigned", [], "AMBULANCE_TAKEN");

  // 1. Claim the ambulance only if it is still AVAILABLE.
  const claimed = await tx.ambulance.updateMany({
    where: { id: ambulanceId, status: "AVAILABLE" },
    data: { status: "BUSY", version: { increment: 1 } },
  });
  if (claimed.count === 0) throw new ApiError(409, "Ambulance no longer available", [], "AMBULANCE_TAKEN");

  // 2. Claim the request only if it is still waiting (also writes status_history).
  await transitionStatus(tx, { requestId, from: request.status, to: "ASSIGNED", actorId, reason: "Ambulance assigned" });

  // 3. Dispatch record. The partial unique index is the last line of defence against double booking.
  const fromLat = ambulance.lastLat ?? ambulance.station.latitude;
  const fromLng = ambulance.lastLng ?? ambulance.station.longitude;
  const distanceKm = round2(haversineKm(fromLat, fromLng, request.latitude, request.longitude));
  const dispatch = await tx.dispatch.create({
    data: { requestId, ambulanceId, driverId: ambulance.driver.id, status: "PENDING", distanceKm },
    select: { id: true },
  });

  // 4. Audit trail, same transaction.
  await writeAudit(tx, {
    actorId, action: "DISPATCH_ASSIGN", entity: "EmergencyRequest", entityId: requestId,
    metadata: { dispatchId: dispatch.id, ambulanceId, distanceKm },
  });

  return {
    dispatchId: dispatch.id, requestId, trackingCode: request.trackingCode, callerUserId: request.callerUserId,
    priority: request.priority, ambulanceId, plateNumber: ambulance.plateNumber,
    driverUserId: ambulance.driver.userId, distanceKm,
  };
}

/** Side effects run AFTER the commit and never block or fail the dispatch. */
const afterAssign = (o: AssignOutcome) => {
  void notify([
    { userId: o.driverUserId, requestId: o.requestId, template: "DISPATCH_NEW_DRIVER", vars: { priority: o.priority, trackingCode: o.trackingCode, distanceKm: o.distanceKm } },
    { userId: o.callerUserId, requestId: o.requestId, template: "AMBULANCE_ASSIGNED_CALLER", vars: { plate: o.plateNumber, trackingCode: o.trackingCode } },
  ]);
};

export async function dispatchAmbulance(requestId: string, ambulanceId: string, actorId: string | null) {
  try {
    const outcome = await prisma.$transaction((tx) => dispatchInTx(tx, requestId, ambulanceId, actorId), TX_OPTIONS);
    afterAssign(outcome);
    return outcome;
  } catch (err) {
    if (isUniqueViolation(err)) throw new ApiError(409, "Ambulance no longer available", [], "AMBULANCE_TAKEN");
    throw err;
  }
}

const queueRequest = async (requestId: string, actorId: string | null) => {
  try {
    await prisma.$transaction(async (tx) => {
      const r = await tx.emergencyRequest.findUnique({ where: { id: requestId }, select: { status: true } });
      if (r?.status === "REQUESTED") {
        await transitionStatus(tx, { requestId, from: "REQUESTED", to: "QUEUED", actorId, reason: "No ambulance available" });
      }
    }, TX_OPTIONS);
  } catch (err) {
    // Someone assigned or cancelled the request in the meantime: nothing left to queue.
    if (!(err instanceof ApiError && err.code === "REQUEST_HANDLED")) throw err;
  }
};

export type AutoDispatchResult =
  | ({ outcome: "ASSIGNED" } & AssignOutcome)
  | { outcome: "QUEUED" | "NOT_ASSIGNED" };

/** Nearest suitable ambulance; falls through to the next candidate when a race is lost; otherwise QUEUED. */
export async function autoDispatch(requestId: string, actorId: string | null, settings?: Settings): Promise<AutoDispatchResult> {
  const r = await prisma.emergencyRequest.findUnique({
    where: { id: requestId },
    select: { status: true, latitude: true, longitude: true, emergencyType: { select: { requiredAmbulanceType: true } } },
  });
  if (!r) throw new ApiError(404, "Emergency request not found");
  if (r.status !== "REQUESTED" && r.status !== "QUEUED") throw new ApiError(409, "Request already handled", [], "REQUEST_HANDLED");

  const cfg = settings ?? (await getSettings());
  const types = compatibleAmbulanceTypes(r.emergencyType.requiredAmbulanceType);

  for (let round = 0; round < 3; round++) {
    const candidates = await findCandidates({
      requestId, lat: r.latitude, lng: r.longitude, types, limit: 5, maxDistanceKm: cfg.autoAssignMaxDistanceKm,
    });
    if (!candidates.length) break;
    for (const c of candidates) {
      try {
        return { outcome: "ASSIGNED", ...(await dispatchAmbulance(requestId, c.ambulanceId, actorId)) };
      } catch (err) {
        if (isAmbulanceTaken(err)) continue; // lost the race: try the next nearest
        throw err;
      }
    }
  }

  await queueRequest(requestId, actorId);
  // Close the window where an ambulance freed up between our search and the queue insert.
  const retry = await findCandidates({
    requestId, lat: r.latitude, lng: r.longitude, types, limit: 1, maxDistanceKm: cfg.autoAssignMaxDistanceKm,
  });
  if (retry.length) {
    try {
      return { outcome: "ASSIGNED", ...(await dispatchAmbulance(requestId, retry[0].ambulanceId, actorId)) };
    } catch (err) {
      if (!isAmbulanceTaken(err) && !(err instanceof ApiError && err.code === "REQUEST_HANDLED")) throw err;
    }
  }
  return { outcome: "QUEUED" };
}

// ======================================================================
// 11.4 Waiting queue: an ambulance became free -> take the top QUEUED request.
// FOR UPDATE SKIP LOCKED means concurrent workers never pick the same request.
// ======================================================================
export async function assignQueuedToAmbulance(ambulanceId: string): Promise<void> {
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const amb = await tx.ambulance.findUnique({ where: { id: ambulanceId }, select: { type: true, status: true, driver: { select: { id: true } } } });
      if (!amb || amb.status !== "AVAILABLE" || !amb.driver) return null;
      const servable = servableRequirements(amb.type);
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT r.id
        FROM emergency_requests r
        JOIN emergency_types t ON t.id = r."emergencyTypeId"
        WHERE r.status = 'QUEUED'
          AND COALESCE(t."requiredAmbulanceType"::text, 'ANY') = ANY(${servable}::text[])
          AND NOT EXISTS (
            SELECT 1 FROM dispatches x
            WHERE x."requestId" = r.id AND x."ambulanceId" = ${ambulanceId}
              AND x.status IN ('REJECTED', 'TIMEOUT', 'CANCELLED')
          )
        ORDER BY r."priorityScore" DESC, r."createdAt" ASC
        LIMIT 1
        FOR UPDATE OF r SKIP LOCKED`;
      if (!rows.length) return null;
      return dispatchInTx(tx, rows[0].id, ambulanceId, null);
    }, TX_OPTIONS);
    if (outcome) afterAssign(outcome);
  } catch (err) {
    if (isAmbulanceTaken(err) || (err instanceof ApiError && err.code === "REQUEST_HANDLED")) return; // benign race
    logger.error(`queue drain failed for ambulance ${ambulanceId}`, err);
  }
}

/** Fire-and-forget hook for every place an ambulance returns to AVAILABLE. */
export const onAmbulanceFreed = (ambulanceId: string): void => {
  void assignQueuedToAmbulance(ambulanceId);
};

// ======================================================================
// 11.3 Driver response and reassignment
// ======================================================================
const notActionable = async (dispatchId: string, driverUserId?: string) => {
  if (driverUserId) {
    const owned = await prisma.dispatch.findFirst({ where: { id: dispatchId, driver: { userId: driverUserId } }, select: { id: true } });
    if (!owned) return new ApiError(404, "Dispatch not found");
  }
  return new ApiError(409, "Dispatch is no longer pending");
};

export async function acceptDispatch(dispatchId: string, driverUserId: string) {
  const out = await prisma.$transaction(async (tx) => {
    const upd = await tx.dispatch.updateMany({
      where: { id: dispatchId, status: "PENDING", driver: { userId: driverUserId } },
      data: { status: "ACCEPTED", respondedAt: new Date() },
    });
    if (upd.count === 0) return null;
    const d = await tx.dispatch.findUniqueOrThrow({ where: { id: dispatchId }, select: { requestId: true } });
    await transitionStatus(tx, { requestId: d.requestId, from: "ASSIGNED", to: "EN_ROUTE", actorId: driverUserId, reason: "Driver accepted" });
    return d;
  }, TX_OPTIONS);
  if (!out) throw await notActionable(dispatchId, driverUserId);
  return { dispatchId, requestId: out.requestId, requestStatus: "EN_ROUTE" as const };
}

/** Reject (driver) or TIMEOUT (background job): free the ambulance, return the request to REQUESTED, re-match. */
export async function rejectDispatch(p: {
  dispatchId: string;
  driverUserId?: string;
  reason: string;
  outcome: "REJECTED" | "TIMEOUT";
  actorId: string | null;
}) {
  const now = new Date();
  const released = await prisma.$transaction(async (tx) => {
    const upd = await tx.dispatch.updateMany({
      where: { id: p.dispatchId, status: "PENDING", ...(p.driverUserId ? { driver: { userId: p.driverUserId } } : {}) },
      data: { status: p.outcome, rejectReason: p.reason, respondedAt: now, endedAt: now },
    });
    if (upd.count === 0) return null;
    const d = await tx.dispatch.findUniqueOrThrow({
      where: { id: p.dispatchId },
      select: { requestId: true, ambulanceId: true, ambulance: { select: { plateNumber: true } }, request: { select: { trackingCode: true } } },
    });
    await tx.ambulance.updateMany({ where: { id: d.ambulanceId, status: "BUSY" }, data: { status: "AVAILABLE", version: { increment: 1 } } });
    await transitionStatus(tx, { requestId: d.requestId, from: "ASSIGNED", to: "REQUESTED", actorId: p.actorId, reason: `${p.outcome}: ${p.reason}` });
    await writeAudit(tx, {
      actorId: p.actorId, action: `DISPATCH_${p.outcome}`, entity: "EmergencyRequest", entityId: d.requestId,
      metadata: { dispatchId: p.dispatchId, ambulanceId: d.ambulanceId, reason: p.reason },
    });
    return d;
  }, TX_OPTIONS);

  if (!released) {
    if (p.driverUserId) throw await notActionable(p.dispatchId, p.driverUserId);
    return null; // timeout job lost the race to an accept/reject: nothing to do
  }

  void notifyRole(Role.DISPATCHER, {
    template: p.outcome === "TIMEOUT" ? "DISPATCH_TIMEOUT" : "DISPATCH_REJECTED",
    requestId: released.requestId,
    vars: { plate: released.ambulance.plateNumber, trackingCode: released.request.trackingCode, reason: p.reason },
  });

  // Automatic re-match, excluding every ambulance that already rejected this request.
  let rematch: AutoDispatchResult["outcome"] | "MANUAL" = "MANUAL";
  try {
    const settings = await getSettings();
    if (settings.autoAssignEnabled) rematch = (await autoDispatch(released.requestId, null, settings)).outcome;
  } catch (err) {
    logger.error(`re-match failed for request ${released.requestId}`, err);
  }
  onAmbulanceFreed(released.ambulanceId);
  return { requestId: released.requestId, rematch };
}

interface LiveDispatchEnd {
  id: string;
  ambulanceId: string;
  hospitalId: string | null;
  driver: { userId: string };
}

/** Ends the live dispatch of a request inside an existing transaction (cancel / reassign). */
export async function endLiveDispatchTx(
  tx: Tx,
  requestId: string,
  reason: string | null,
  ambulanceNext: "AVAILABLE" | "OFFLINE" = "AVAILABLE",
): Promise<LiveDispatchEnd | null> {
  const live = await tx.dispatch.findFirst({
    where: { requestId, status: { in: LIVE_DISPATCH } },
    select: { id: true, ambulanceId: true, hospitalId: true, driver: { select: { userId: true } } },
  });
  if (!live) return null;
  await tx.dispatch.update({ where: { id: live.id }, data: { status: "CANCELLED", endedAt: new Date(), rejectReason: reason } });
  await tx.ambulance.updateMany({ where: { id: live.ambulanceId, status: "BUSY" }, data: { status: ambulanceNext, version: { increment: 1 } } });
  // A hospital bed reserved for this patient goes back to the pool.
  if (live.hospitalId) await tx.hospital.update({ where: { id: live.hospitalId }, data: { availableBeds: { increment: 1 } } });
  return live;
}

export async function reassign(
  requestId: string,
  actorId: string,
  input: { ambulanceId?: string; reason: string; markAmbulanceOffline: boolean },
) {
  const released = await prisma.$transaction(async (tx) => {
    const r = await tx.emergencyRequest.findUnique({ where: { id: requestId }, select: { status: true, trackingCode: true } });
    if (!r) throw new ApiError(404, "Emergency request not found");
    // Illegal when the patient is already picked up (state machine decides).
    await transitionStatus(tx, { requestId, from: r.status, to: "REQUESTED", actorId, reason: `Reassigned: ${input.reason}` });
    const end = await endLiveDispatchTx(tx, requestId, input.reason, input.markAmbulanceOffline ? "OFFLINE" : "AVAILABLE");
    if (!end) throw new ApiError(409, "There is no live dispatch to reassign");
    await writeAudit(tx, { actorId, action: "DISPATCH_REASSIGN", entity: "EmergencyRequest", entityId: requestId, metadata: { reason: input.reason, previousAmbulanceId: end.ambulanceId } });
    return { ...end, trackingCode: r.trackingCode };
  }, TX_OPTIONS);

  void notify([{ userId: released.driver.userId, requestId, template: "DISPATCH_RELEASED_DRIVER", vars: { trackingCode: released.trackingCode } }]);
  if (released.hospitalId) await invalidateCache(CACHE_KEYS.hospitalsOpen);

  const result = input.ambulanceId
    ? { outcome: "ASSIGNED" as const, ...(await dispatchAmbulance(requestId, input.ambulanceId, actorId)) }
    : await autoDispatch(requestId, actorId);
  if (!input.markAmbulanceOffline) onAmbulanceFreed(released.ambulanceId);
  return result;
}

// ======================================================================
// Trip status (driver) / completion (driver or hospital)
// ======================================================================
const dispatchContextSelect = {
  id: true, status: true, requestId: true, ambulanceId: true, hospitalId: true,
  hospital: { select: { id: true, latitude: true, longitude: true, userId: true } },
  request: { select: { status: true, latitude: true, longitude: true, trackingCode: true, callerUserId: true } },
} satisfies Prisma.DispatchSelect;
type DispatchContext = Prisma.DispatchGetPayload<{ select: typeof dispatchContextSelect }>;

export type TripStatus = Extract<EmergencyStatus, "ARRIVED" | "PICKED_UP" | "AT_HOSPITAL" | "COMPLETED">;

async function applyTripStatusTx(tx: Tx, d: DispatchContext, to: TripStatus, actorId: string, settings: Settings | null) {
  const from = d.request.status;
  assertTransition(from, to);
  const now = new Date();
  const base = { requestId: d.requestId, from, to, actorId };

  // Ambulance position is status-based: it is refreshed at every status change (spec section 1).
  const locate = (lat: number, lng: number) =>
    tx.ambulance.update({ where: { id: d.ambulanceId }, data: { lastLat: lat, lastLng: lng, lastLocationAt: now } });

  switch (to) {
    case "ARRIVED":
      await transitionStatus(tx, base);
      await locate(d.request.latitude, d.request.longitude);
      break;
    case "PICKED_UP":
      await transitionStatus(tx, base);
      await tx.dispatch.update({ where: { id: d.id }, data: { status: "ACTIVE" } });
      await locate(d.request.latitude, d.request.longitude);
      break;
    case "AT_HOSPITAL":
      if (!d.hospital) throw new ApiError(409, "Select a destination hospital before arriving at the hospital");
      await transitionStatus(tx, base);
      await locate(d.hospital.latitude, d.hospital.longitude);
      break;
    case "COMPLETED": {
      if (!d.hospital) throw new ApiError(409, "No destination hospital on this dispatch");
      const km = round2(haversineKm(d.request.latitude, d.request.longitude, d.hospital.latitude, d.hospital.longitude));
      const fee = settings!.baseFare + Math.ceil(km) * settings!.perKmRate; // integer BDT, never a float
      await transitionStatus(tx, { ...base, data: { completedAt: now, feeAmount: fee, distanceKm: km } });
      await tx.dispatch.update({ where: { id: d.id }, data: { status: "DONE", endedAt: now } });
      await tx.ambulance.updateMany({
        where: { id: d.ambulanceId, status: "BUSY" },
        data: { status: "AVAILABLE", lastLat: d.hospital.latitude, lastLng: d.hospital.longitude, lastLocationAt: now, version: { increment: 1 } },
      });
      await writeAudit(tx, { actorId, action: "TRIP_COMPLETED", entity: "EmergencyRequest", entityId: d.requestId, metadata: { feeAmount: fee, distanceKm: km } });
      return { feeAmount: fee };
    }
  }
  return { feeAmount: undefined };
}

const afterTripStatus = (d: DispatchContext, to: TripStatus, feeAmount?: number) => {
  if (to !== "COMPLETED") return;
  void notify([{ userId: d.request.callerUserId, requestId: d.requestId, template: "TRIP_COMPLETED", vars: { trackingCode: d.request.trackingCode, amount: feeAmount ?? 0 } }]);
  onAmbulanceFreed(d.ambulanceId);
};

export async function updateTripStatus(dispatchId: string, driverUserId: string, to: TripStatus) {
  const settings = to === "COMPLETED" ? await getSettings() : null;
  const { d, feeAmount } = await prisma.$transaction(async (tx) => {
    const found = await tx.dispatch.findFirst({ where: { id: dispatchId, driver: { userId: driverUserId } }, select: dispatchContextSelect });
    if (!found) throw new ApiError(404, "Dispatch not found");
    if (found.status !== "ACCEPTED" && found.status !== "ACTIVE") throw new ApiError(409, "Dispatch is not active");
    const res = await applyTripStatusTx(tx, found, to, driverUserId, settings);
    return { d: found, feeAmount: res.feeAmount };
  }, TX_OPTIONS);
  afterTripStatus(d, to, feeAmount);
  return { dispatchId, requestId: d.requestId, requestStatus: to, feeAmount };
}

/** Hospital staff confirm arrival & handover: AT_HOSPITAL -> COMPLETED. */
export async function confirmArrival(dispatchId: string, hospitalUserId: string) {
  const settings = await getSettings();
  const { d, feeAmount } = await prisma.$transaction(async (tx) => {
    const found = await tx.dispatch.findFirst({
      where: { id: dispatchId, hospital: { userId: hospitalUserId }, status: { in: ["ACCEPTED", "ACTIVE"] } },
      select: dispatchContextSelect,
    });
    if (!found) throw new ApiError(404, "No incoming dispatch found for this hospital");
    const res = await applyTripStatusTx(tx, found, "COMPLETED", hospitalUserId, settings);
    return { d: found, feeAmount: res.feeAmount };
  }, TX_OPTIONS);
  afterTripStatus(d, "COMPLETED", feeAmount);
  return { dispatchId, requestId: d.requestId, requestStatus: "COMPLETED" as const, feeAmount };
}

// ======================================================================
// 11.6 Hospital selection (bed reserved with a conditional update)
// ======================================================================
export async function selectHospital(dispatchId: string, hospitalId: string, actor: { userId: string; role: Role }) {
  const result = await prisma.$transaction(async (tx) => {
    const d = await tx.dispatch.findFirst({
      where: { id: dispatchId, ...(actor.role === Role.DRIVER ? { driver: { userId: actor.userId } } : {}) },
      select: {
        status: true, hospitalId: true, ambulance: { select: { plateNumber: true } },
        request: { select: { id: true, status: true, trackingCode: true, priority: true, emergencyType: { select: { name: true } } } },
      },
    });
    if (!d) throw new ApiError(404, "Dispatch not found");
    if (d.status !== "ACCEPTED" && d.status !== "ACTIVE") throw new ApiError(409, "Dispatch is not active");
    if (!["EN_ROUTE", "ARRIVED", "PICKED_UP"].includes(d.request.status)) {
      throw new ApiError(409, "A hospital can only be selected while the ambulance is en route or has the patient");
    }
    if (d.hospitalId === hospitalId) {
      const same = await tx.hospital.findUniqueOrThrow({ where: { id: hospitalId }, select: { userId: true } });
      return { changed: false, incoming: null as NotifyItem | null, hospitalUserId: same.userId };
    }

    // Reserve a bed: only succeeds while the hospital is verified, not diverted and has capacity.
    const reserved = await tx.hospital.updateMany({
      where: { id: hospitalId, isVerified: true, isDiverted: false, availableBeds: { gt: 0 } },
      data: { availableBeds: { decrement: 1 } },
    });
    if (reserved.count === 0) {
      const exists = await tx.hospital.findUnique({ where: { id: hospitalId }, select: { id: true } });
      throw exists ? new ApiError(409, "Hospital cannot accept patients right now") : new ApiError(404, "Hospital not found");
    }
    if (d.hospitalId) await tx.hospital.update({ where: { id: d.hospitalId }, data: { availableBeds: { increment: 1 } } });
    await tx.dispatch.update({ where: { id: dispatchId }, data: { hospitalId } });
    await writeAudit(tx, { actorId: actor.userId, action: "HOSPITAL_SELECTED", entity: "EmergencyRequest", entityId: d.request.id, metadata: { hospitalId, previousHospitalId: d.hospitalId } });

    const hospital = await tx.hospital.findUniqueOrThrow({ where: { id: hospitalId }, select: { userId: true } });
    const incoming: NotifyItem = {
      userId: hospital.userId, requestId: d.request.id, template: "HOSPITAL_INCOMING",
      vars: { priority: d.request.priority, emergencyType: d.request.emergencyType.name, trackingCode: d.request.trackingCode, plate: d.ambulance.plateNumber },
    };
    return { changed: true, incoming, hospitalUserId: hospital.userId };
  }, TX_OPTIONS);

  // After commit: cache + notification (never inside the transaction).
  if (result.changed) {
    await invalidateCache(CACHE_KEYS.hospitalsOpen);
    if (result.incoming) void notify([result.incoming]);
  }
  return { dispatchId, hospitalId };
}

// ======================================================================
// Driver reads
// ======================================================================
const driverDispatchSelect = {
  id: true, status: true, assignedAt: true, respondedAt: true, distanceKm: true,
  ambulance: { select: { id: true, plateNumber: true, type: true } },
  hospital: { select: { id: true, name: true, address: true, latitude: true, longitude: true } },
  request: {
    select: {
      trackingCode: true, status: true, priority: true, patientCount: true, notes: true, latitude: true, longitude: true,
      address: true, callerName: true, callerPhone: true, emergencyType: { select: { name: true } },
    },
  },
} satisfies Prisma.DispatchSelect;

export const getCurrentDispatch = (driverUserId: string) =>
  prisma.dispatch.findFirst({
    where: { status: { in: LIVE_DISPATCH }, driver: { userId: driverUserId } },
    orderBy: { assignedAt: "desc" },
    select: driverDispatchSelect,
  });

export const getDriverHistory = async (driverUserId: string, page: number, limit: number) => {
  const where: Prisma.DispatchWhereInput = { driver: { userId: driverUserId }, status: { notIn: LIVE_DISPATCH } };
  const [items, total] = await prisma.$transaction([
    prisma.dispatch.findMany({ where, orderBy: { assignedAt: "desc" }, ...paginate(page, limit), select: driverDispatchSelect }),
    prisma.dispatch.count({ where }),
  ]);
  return { items, meta: buildMeta(page, limit, total) };
};
