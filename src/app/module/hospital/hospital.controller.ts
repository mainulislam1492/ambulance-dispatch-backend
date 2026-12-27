import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { confirmArrival } from "../dispatch/dispatch.service";
import * as s from "./hospital.service";

export const open = catchAsync(async (req, res) => {
  const { requestId } = req.query as { requestId?: string };
  sendResponse(res, { message: "Hospitals accepting patients", data: await s.openHospitals(requestId, req.user!) });
});
export const create = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Hospital created", data: await s.createHospital(req.body, req.user!.userId) }));
export const list = catchAsync(async (req, res) => {
  const { items, meta } = await s.listHospitals(req.query as never);
  sendResponse(res, { message: "Hospitals", data: items, meta });
});
export const get = catchAsync(async (req, res) => sendResponse(res, { message: "Hospital", data: await s.getHospital(req.params.id) }));
export const update = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Hospital updated", data: await s.updateHospital(req.params.id, req.body, req.user!.userId) }));
export const remove = catchAsync(async (req, res) => {
  await s.deleteHospital(req.params.id, req.user!.userId);
  sendResponse(res, { message: "Hospital deleted" });
});

export const mine = catchAsync(async (req, res) => sendResponse(res, { message: "Hospital profile", data: await s.getMine(req.user!.userId) }));
export const updateMine = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Profile updated", data: await s.updateMyProfile(req.user!.userId, req.body) }));
export const capacity = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Capacity updated", data: await s.updateCapacity(req.user!.userId, req.body) }));
export const diversion = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Diversion status updated", data: await s.setDiversion(req.user!.userId, req.body.isDiverted) }));
export const incoming = catchAsync(async (req, res) => sendResponse(res, { message: "Incoming patients", data: await s.incoming(req.user!.userId) }));
export const arrivals = catchAsync(async (req, res) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, meta } = await s.pastArrivals(req.user!.userId, page, limit);
  sendResponse(res, { message: "Past arrivals", data: items, meta });
});
export const confirm = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Arrival confirmed", data: await confirmArrival(req.params.dispatchId, req.user!.userId) }));
