import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ApiError } from "../../utils/ApiError";
import * as s from "./driver.service";

export const create = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Driver created", data: await s.createDriver(req.body, req.user!.userId) }));
export const list = catchAsync(async (req, res) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, meta } = await s.listDrivers(page, limit);
  sendResponse(res, { message: "Drivers", data: items, meta });
});
export const get = catchAsync(async (req, res) => sendResponse(res, { message: "Driver", data: await s.getDriver(req.params.id) }));
export const update = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Driver updated", data: await s.updateDriver(req.params.id, req.body, req.user!.userId) }));
export const assignAmbulance = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Ambulance assignment updated", data: await s.assignAmbulance(req.params.id, req.body.ambulanceId, req.user!.userId) }));
export const uploadLicense = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, "A file is required");
  sendResponse(res, { message: "Licence uploaded", data: await s.uploadLicense(req.params.id, req.file.buffer, req.user!) });
});
