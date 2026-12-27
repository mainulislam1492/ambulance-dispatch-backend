import { AmbulanceStatus, AmbulanceType, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { destroyAsset, uploadBuffer } from "../../lib/cloudinary";
import { ApiError } from "../../utils/ApiError";
import { auditAsync } from "../../utils/audit";
import { buildMeta, paginate } from "../../utils/pagination";
import { onAmbulanceFreed } from "../dispatch/dispatch.service";

const select = {
  id: true, plateNumber: true, type: true, status: true, stationId: true, lastLat: true, lastLng: true, lastLocationAt: true,
  documentUrl: true, createdAt: true,
  station: { select: { id: true, name: true, zone: true } },
  driver: { select: { id: true, user: { select: { name: true, phone: true } } } },
} satisfies Prisma.AmbulanceSelect;

export const createAmbulance = async (data: { plateNumber: string; type: AmbulanceType; stationId: string; status: "AVAILABLE" | "OFFLINE" }, actorId: string) => {
  const a = await prisma.ambulance.create({ data, select });
  auditAsync({ actorId, action: "AMBULANCE_CREATE", entity: "Ambulance", entityId: a.id });
  return a;
};

export const listAmbulances = async (q: { page: number; limit: number; status?: AmbulanceStatus; type?: AmbulanceType; stationId?: string }) => {
  const where: Prisma.AmbulanceWhereInput = { status: q.status, type: q.type, stationId: q.stationId };
  const [items, total] = await prisma.$transaction([
    prisma.ambulance.findMany({ where, orderBy: { plateNumber: "asc" }, ...paginate(q.page, q.limit), select }),
    prisma.ambulance.count({ where }),
  ]);
  return { items, meta: buildMeta(q.page, q.limit, total) };
};

export const getAmbulance = async (id: string) => {
  const a = await prisma.ambulance.findUnique({ where: { id }, select });
  if (!a) throw new ApiError(404, "Ambulance not found");
  return a;
};

export const updateAmbulance = async (
  id: string,
  data: Partial<{ plateNumber: string; type: AmbulanceType; stationId: string; status: "AVAILABLE" | "OFFLINE" }>,
  actorId: string,
) => {
  // A BUSY ambulance is owned by a live dispatch: admins cannot flip its status or type underneath it.
  const guarded = data.status !== undefined || data.type !== undefined;
  const res = await prisma.ambulance.updateMany({
    where: { id, ...(guarded ? { status: { not: "BUSY" } } : {}) },
    data: { ...data, version: { increment: 1 } },
  });
  if (res.count === 0) {
    const exists = await prisma.ambulance.findUnique({ where: { id }, select: { id: true } });
    throw exists ? new ApiError(409, "Ambulance is on a live dispatch") : new ApiError(404, "Ambulance not found");
  }
  if (data.status === "AVAILABLE") onAmbulanceFreed(id);
  auditAsync({ actorId, action: "AMBULANCE_UPDATE", entity: "Ambulance", entityId: id, metadata: data });
  return getAmbulance(id);
};

export const deleteAmbulance = async (id: string, actorId: string) => {
  const a = await prisma.ambulance.findUnique({ where: { id }, select: { status: true, documentPublicId: true } });
  if (!a) throw new ApiError(404, "Ambulance not found");
  if (a.status === "BUSY") throw new ApiError(409, "Ambulance is on a live dispatch");
  await prisma.ambulance.delete({ where: { id } }); // P2003 if it has dispatch history -> 409 (set it OFFLINE instead)
  await destroyAsset(a.documentPublicId);
  auditAsync({ actorId, action: "AMBULANCE_DELETE", entity: "Ambulance", entityId: id });
};

export const uploadDocument = async (id: string, file: Buffer, actorId: string) => {
  const current = await prisma.ambulance.findUnique({ where: { id }, select: { documentPublicId: true } });
  if (!current) throw new ApiError(404, "Ambulance not found");
  const asset = await uploadBuffer(file, "ambulance-documents");
  await prisma.ambulance.update({ where: { id }, data: { documentUrl: asset.secureUrl, documentPublicId: asset.publicId } });
  await destroyAsset(current.documentPublicId); // only after the new asset is safely stored
  auditAsync({ actorId, action: "AMBULANCE_DOCUMENT_UPLOAD", entity: "Ambulance", entityId: id });
  return { documentUrl: asset.secureUrl };
};

// ---- Driver self-service ----
const myAmbulanceId = async (driverUserId: string) => {
  const d = await prisma.driver.findUnique({ where: { userId: driverUserId }, select: { ambulanceId: true } });
  if (!d?.ambulanceId) throw new ApiError(409, "No ambulance is assigned to you");
  return d.ambulanceId;
};

export const setAvailability = async (driverUserId: string, status: "AVAILABLE" | "OFFLINE") => {
  const id = await myAmbulanceId(driverUserId);
  const from: AmbulanceStatus = status === "AVAILABLE" ? "OFFLINE" : "AVAILABLE";
  const res = await prisma.ambulance.updateMany({ where: { id, status: from }, data: { status, version: { increment: 1 } } });
  if (res.count === 0) {
    const cur = await prisma.ambulance.findUnique({ where: { id }, select: { status: true } });
    if (cur?.status === "BUSY") throw new ApiError(409, "Finish your current dispatch before changing availability");
    // already in the requested state: idempotent
  } else if (status === "AVAILABLE") {
    onAmbulanceFreed(id); // pick up the top queued request right away
  }
  return { ambulanceId: id, status };
};

export const updateMyLocation = async (driverUserId: string, latitude: number, longitude: number) => {
  const id = await myAmbulanceId(driverUserId);
  await prisma.ambulance.update({ where: { id }, data: { lastLat: latitude, lastLng: longitude, lastLocationAt: new Date() } });
  return { ambulanceId: id, latitude, longitude };
};
