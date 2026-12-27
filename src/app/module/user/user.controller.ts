import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ApiError } from "../../utils/ApiError";
import * as s from "./user.service";

export const updateProfile = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Profile updated", data: await s.updateProfile(req.user!.userId, req.body) }));
export const uploadAvatar = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, "A file is required");
  sendResponse(res, { message: "Avatar updated", data: await s.uploadAvatar(req.user!.userId, req.file.buffer) });
});
export const upsertMedical = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Medical information saved", data: await s.upsertMedical(req.user!.userId, req.body) }));
export const changePassword = catchAsync(async (req, res) => {
  await s.changePassword(req.user!.userId, req.body.currentPassword, req.body.newPassword);
  sendResponse(res, { message: "Password changed. Please log in again on your other devices." });
});
