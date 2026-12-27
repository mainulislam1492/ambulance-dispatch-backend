import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma";
import { destroyAsset, uploadBuffer } from "../../lib/cloudinary";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { auditAsync } from "../../utils/audit";
import { revokeAllRefreshTokens, userSelect } from "../auth/auth.service";

export const updateProfile = (userId: string, data: { name?: string; phone?: string }) =>
  prisma.user.update({ where: { id: userId }, data, select: userSelect });

export const uploadAvatar = async (userId: string, file: Buffer) => {
  const current = await prisma.user.findUnique({ where: { id: userId }, select: { avatarPublicId: true } });
  const asset = await uploadBuffer(file, "avatars");
  await prisma.user.update({ where: { id: userId }, data: { avatarUrl: asset.secureUrl, avatarPublicId: asset.publicId } });
  await destroyAsset(current?.avatarPublicId);
  return { avatarUrl: asset.secureUrl };
};

export const upsertMedical = (userId: string, data: {
  bloodGroup?: string | null; allergies?: string[]; chronicConditions?: string[]; emergencyContactName?: string | null; emergencyContactPhone?: string | null;
}) =>
  prisma.patientProfile.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
    select: { bloodGroup: true, allergies: true, chronicConditions: true, emergencyContactName: true, emergencyContactPhone: true },
  });

export const changePassword = async (userId: string, currentPassword: string, newPassword: string) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { passwordHash: true } });
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) throw new ApiError(400, "Current password is incorrect");
  const passwordHash = await bcrypt.hash(newPassword, config.bcryptSaltRounds);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });
  await revokeAllRefreshTokens(userId); // every other session must log in again
  auditAsync({ actorId: userId, action: "PASSWORD_CHANGED", entity: "User", entityId: userId });
};
