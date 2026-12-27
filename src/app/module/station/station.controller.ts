import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import * as s from "./station.service";

export const list = catchAsync(async (_req, res) => sendResponse(res, { message: "Stations", data: await s.listStations() }));
export const get = catchAsync(async (req, res) => sendResponse(res, { message: "Station", data: await s.getStation(req.params.id) }));
export const create = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Station created", data: await s.createStation(req.body, req.user!.userId) }));
export const update = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Station updated", data: await s.updateStation(req.params.id, req.body, req.user!.userId) }));
export const remove = catchAsync(async (req, res) => {
  await s.deleteStation(req.params.id, req.user!.userId);
  sendResponse(res, { message: "Station deleted" });
});
