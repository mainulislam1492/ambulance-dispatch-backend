import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ApiError } from "../../utils/ApiError";
import * as s from "./ambulance.service";

export const create = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Ambulance created", data: await s.createAmbulance(req.body, req.user!.userId) }));
export const list = catchAsync(async (req, res) => {
  const { items, meta } = await s.listAmbulances(req.query as never);
  sendResponse(res, { message: "Ambulances", data: items, meta });
});
export const get = catchAsync(async (req, res) => sendResponse(res, { message: "Ambulance", data: await s.getAmbulance(req.params.id) }));
export const update = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Ambulance updated", data: await s.updateAmbulance(req.params.id, req.body, req.user!.userId) }));
export const remove = catchAsync(async (req, res) => {
  await s.deleteAmbulance(req.params.id, req.user!.userId);
  sendResponse(res, { message: "Ambulance deleted" });
});
export const uploadDocument = catchAsync(async (req, res) => {
  if (!req.file) throw new ApiError(400, "A file is required");
  sendResponse(res, { message: "Document uploaded", data: await s.uploadDocument(req.params.id, req.file.buffer, req.user!.userId) });
});
export const availability = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Availability updated", data: await s.setAvailability(req.user!.userId, req.body.status) }));
export const location = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Location updated", data: await s.updateMyLocation(req.user!.userId, req.body.latitude, req.body.longitude) }));
