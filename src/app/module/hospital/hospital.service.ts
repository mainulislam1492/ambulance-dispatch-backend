import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { auditAsync } from "../../utils/audit";
import { CACHE_KEYS, cached, invalidateCache } from "../../utils/cache";
import { haversineKm, round2 } from "../../utils/haversine";
import { buildMeta, paginate } from "../../utils/pagination";
import { LIVE_DISPATCH } from "../dispatch/dispatch.constants";

const select = {
  id: true, name: true, address: true, phone: true, latitude: true, longitude: true, availableBeds: true, icuBeds: true,
  emergencyBays: true, specialties: true, isDiverted: true, isVerified: true, createdAt: true,
} satisfies Prisma.HospitalSelect;

type OpenHospital = { id: string; name: string; address: string; phone: string | null; latitude: number; longitude: number; availableBeds: number; icuBeds: number; emergencyBays: number; specialties: string[] };

const loadOpen = () =>
  cached<OpenHospital[]>(CACHE_KEYS.hospitalsOpen, 45, () =>
    prisma.hospital.findMany({
      where: { isVerified: true, isDiverted: false, availableBeds: { gt: 0 } }, // served by the (isDiverted, availableBeds) index
      select: { id: true, name: true, address: true, phone: true, latitude: true, longitude: true, availableBeds: true, icuBeds: true, emergencyBays: true, specialties: true },
    }),
  );

/** Open hospitals (cached). With a request id: filtered by needed specialty and ranked by distance, all in memory over the small cached list. */
export const openHospitals = async (requestId: string | undefined, actor: { userId: string; role: string }) => {
  const list = await loadOpen();
  if (!requestId) return list;

  if (actor.role === "DRIVER") {
    const mine = await prisma.dispatch.findFirst({
      where: { requestId, status: { in: LIVE_DISPATCH }, driver: { userId: actor.userId } }, select: { id: true },
    });
    if (!mine) throw new ApiError(403, "This request is not assigned to you");
  }
  const r = await prisma.emergencyRequest.findUnique({
    where: { id: requestId },
    select: { latitude: true, longitude: true, emergencyType: { select: { requiredSpecialty: true } } },
  });
  if (!r) throw new ApiError(404, "Emergency request not found");
  const need = r.emergencyType.requiredSpecialty;
  const ranked = list
    .map((h) => ({ ...h, distanceKm: round2(haversineKm(r.latitude, r.longitude, h.latitude, h.longitude)), matchesSpecialty: !need || h.specialties.includes(need) }))
    .sort((a, b) => Number(b.matchesSpecialty) - Number(a.matchesSpecialty) || a.distanceKm - b.distanceKm);
  return ranked;
};

// ---- Admin CRUD ----
export const createHospital = async (input: any, actorId: string) => {
  const { staff, ...fields } = input;
  const passwordHash = await bcrypt.hash(staff.password, config.bcryptSaltRounds);
  const hospital = await prisma.hospital.create({
    data: { ...fields, user: { create: { name: staff.name, email: staff.email, phone: fields.phone, passwordHash, role: "HOSPITAL" } } },
    select,
  });
  await invalidateCache(CACHE_KEYS.hospitalsOpen);
  auditAsync({ actorId, action: "HOSPITAL_CREATE", entity: "Hospital", entityId: hospital.id });
  return hospital;
};

export const listHospitals = async (q: { page: number; limit: number; verified?: "true" | "false" }) => {
  const where: Prisma.HospitalWhereInput = q.verified ? { isVerified: q.verified === "true" } : {};
  const [items, total] = await prisma.$transaction([
    prisma.hospital.findMany({ where, orderBy: { name: "asc" }, ...paginate(q.page, q.limit), select }),
    prisma.hospital.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
};

export const getHospital = async (id: string) => {
  const h = await prisma.hospital.findUnique({ where: { id }, select });
  if (!h) throw new ApiError(404, "Hospital not found");
  return h;
};

export const updateHospital = async (id: string, data: Prisma.HospitalUpdateInput, actorId: string) => {
  const h = await prisma.hospital.update({ where: { id }, data, select });
  await invalidateCache(CACHE_KEYS.hospitalsOpen);
  auditAsync({ actorId, action: "HOSPITAL_UPDATE", entity: "Hospital", entityId: id, metadata: data as Prisma.InputJsonValue });
  return h;
};

export const deleteHospital = async (id: string, actorId: string) => {
  await prisma.hospital.delete({ where: { id } }); // P2003 when dispatch history exists -> 409
  await invalidateCache(CACHE_KEYS.hospitalsOpen);
  auditAsync({ actorId, action: "HOSPITAL_DELETE", entity: "Hospital", entityId: id });
};

// ---- Hospital staff (own hospital) ----
export const getMine = async (userId: string) => {
  const h = await prisma.hospital.findUnique({ where: { userId }, select });
  if (!h) throw new ApiError(404, "No hospital is linked to this account");
  return h;
};

const updateMine = async (userId: string, data: Prisma.HospitalUpdateManyMutationInput) => {
  const res = await prisma.hospital.updateMany({ where: { userId }, data });
  if (res.count === 0) throw new ApiError(404, "No hospital is linked to this account");
  await invalidateCache(CACHE_KEYS.hospitalsOpen);
  return getMine(userId);
};

export const updateMyProfile = (userId: string, data: Prisma.HospitalUpdateManyMutationInput) => updateMine(userId, data);
export const updateCapacity = (userId: string, data: { availableBeds?: number; icuBeds?: number; emergencyBays?: number }) => updateMine(userId, data);
export const setDiversion = (userId: string, isDiverted: boolean) => updateMine(userId, { isDiverted });

const incomingSelect = {
  id: true, status: true, assignedAt: true, hospitalId: true,
  ambulance: { select: { plateNumber: true, type: true } },
  request: { select: { trackingCode: true, status: true, priority: true, patientCount: true, notes: true, emergencyType: { select: { name: true } } } },
} satisfies Prisma.DispatchSelect;

export const incoming = (userId: string) =>
  prisma.dispatch.findMany({
    where: {
      hospital: { userId },
      status: { in: ["ACCEPTED", "ACTIVE"] },
      request: { status: { in: ["EN_ROUTE", "ARRIVED", "PICKED_UP", "AT_HOSPITAL"] } },
    },
    orderBy: [{ request: { priorityScore: "desc" } }, { assignedAt: "asc" }],
    take: 100,
    select: incomingSelect,
  });

export const pastArrivals = async (userId: string, page: number, limit: number) => {
  const where: Prisma.DispatchWhereInput = { hospital: { userId }, status: "DONE" };
  const [items, total] = await prisma.$transaction([
    prisma.dispatch.findMany({ where, orderBy: { endedAt: "desc" }, ...paginate(page, limit), select: { ...incomingSelect, endedAt: true } }),
    prisma.dispatch.count({ where }),
  ]);
  return { items, meta: buildMeta(page, limit, total) };
};
