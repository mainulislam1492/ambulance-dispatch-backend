import bcrypt from "bcryptjs";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { destroyAsset, uploadBuffer } from "../../lib/cloudinary";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { auditAsync } from "../../utils/audit";
import { buildMeta, paginate } from "../../utils/pagination";

const select = {
  id: true, licenseNo: true, licenseImageUrl: true, ambulanceId: true, createdAt: true,
  user: { select: { id: true, name: true, email: true, phone: true, status: true } },
  ambulance: { select: { id: true, plateNumber: true, type: true, status: true } },
} satisfies Prisma.DriverSelect;

export const createDriver = async (
  input: { name: string; email: string; phone: string; password: string; licenseNo: string; ambulanceId?: string },
  actorId: string,
) => {
  const passwordHash = await bcrypt.hash(input.password, config.bcryptSaltRounds);
  // User + Driver in one nested write (single transaction).
  const driver = await prisma.driver.create({
    data: {
      licenseNo: input.licenseNo,
      ...(input.ambulanceId ? { ambulance: { connect: { id: input.ambulanceId } } } : {}),
      user: { create: { name: input.name, email: input.email, phone: input.phone, passwordHash, role: "DRIVER" } },
    },
    select,
  });
  auditAsync({ actorId, action: "DRIVER_CREATE", entity: "Driver", entityId: driver.id });
  return driver;
};

export const listDrivers = async (page: number, limit: number) => {
  const [items, total] = await prisma.$transaction([
    prisma.driver.findMany({ orderBy: { createdAt: "desc" }, ...paginate(page, limit), select }),
    prisma.driver.count(),
  ]);
  return { items, meta: buildMeta(page, limit, total) };
};

export const getDriver = async (id: string) => {
  const d = await prisma.driver.findUnique({ where: { id }, select });
  if (!d) throw new ApiError(404, "Driver not found");
  return d;
};

export const updateDriver = async (id: string, data: { name?: string; phone?: string; licenseNo?: string }, actorId: string) => {
  const { name, phone, licenseNo } = data;
  const driver = await prisma.driver.update({
    where: { id },
    data: { ...(licenseNo ? { licenseNo } : {}), ...(name || phone ? { user: { update: { name, phone } } } : {}) },
    select,
  });
  auditAsync({ actorId, action: "DRIVER_UPDATE", entity: "Driver", entityId: id });
  return driver;
};

export const assignAmbulance = async (id: string, ambulanceId: string | null, actorId: string) => {
  const driver = await prisma.$transaction(async (tx) => {
    const current = await tx.driver.findUnique({ where: { id }, select: { ambulance: { select: { id: true, status: true } } } });
    if (!current) throw new ApiError(404, "Driver not found");
    if (current.ambulance?.status === "BUSY") throw new ApiError(409, "Driver's ambulance is on a live dispatch");
    if (ambulanceId) {
      const target = await tx.ambulance.findUnique({ where: { id: ambulanceId }, select: { id: true } });
      if (!target) throw new ApiError(404, "Ambulance not found");
    }
    // @unique on ambulanceId: a second driver on the same ambulance fails with P2002 -> 409.
    return tx.driver.update({ where: { id }, data: { ambulanceId }, select });
  });
  auditAsync({ actorId, action: "DRIVER_ASSIGN_AMBULANCE", entity: "Driver", entityId: id, metadata: { ambulanceId } });
  return driver;
};

export const uploadLicense = async (id: string, file: Buffer, actor: { userId: string; role: string }) => {
  const driver = await prisma.driver.findUnique({ where: { id }, select: { userId: true, licenseImagePublicId: true } });
  if (!driver) throw new ApiError(404, "Driver not found");
  if (actor.role === "DRIVER" && driver.userId !== actor.userId) throw new ApiError(403, "You can only upload your own licence");
  const asset = await uploadBuffer(file, "licenses");
  await prisma.driver.update({ where: { id }, data: { licenseImageUrl: asset.secureUrl, licenseImagePublicId: asset.publicId } });
  await destroyAsset(driver.licenseImagePublicId);
  auditAsync({ actorId: actor.userId, action: "LICENSE_UPLOAD", entity: "Driver", entityId: id });
  return { licenseImageUrl: asset.secureUrl };
};
