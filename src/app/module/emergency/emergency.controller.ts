import { ApiError } from "../../utils/ApiError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import * as service from "./emergency.service";

const IDEMPOTENCY_KEY = /^[A-Za-z0-9_\-:.]{8,128}$/;

export const types = catchAsync(async (_req, res) => {
  sendResponse(res, { message: "Emergency types", data: await service.getEmergencyTypes() });
});

export const create = catchAsync(async (req, res) => {
  const header = req.headers["idempotency-key"];
  const key = Array.isArray(header) ? header[0] : header;
  if (key !== undefined && !IDEMPOTENCY_KEY.test(key)) {
    throw new ApiError(400, "Idempotency-Key must be 8-128 characters: letters, digits, _ - : .");
  }
  const data = await service.createEmergency(req.body, key, req.user && { userId: req.user.userId, role: req.user.role });
  sendResponse(res, {
    statusCode: data.duplicate ? 200 : 201,
    message: data.duplicate ? "Request already received" : "Emergency request received",
    data,
  });
});

export const track = catchAsync(async (req, res) => {
  sendResponse(res, { message: "Request status", data: await service.trackByCode(req.params.trackingCode) });
});

export const cancelByCode = catchAsync(async (req, res) => {
  const data = await service.cancelRequest(
    { trackingCode: req.params.trackingCode },
    { userId: null },
    { reason: req.body.reason ?? "Cancelled by caller" },
  );
  sendResponse(res, { message: "Request cancelled", data });
});

export const list = catchAsync(async (req, res) => {
  const { items, meta } = await service.listEmergencies(req.query as never, req.user!.role);
  sendResponse(res, { message: "Emergency requests", data: items, meta });
});

export const detail = catchAsync(async (req, res) => {
  sendResponse(res, { message: "Emergency detail", data: await service.getEmergencyDetail(req.params.id) });
});

export const overridePriority = catchAsync(async (req, res) => {
  const data = await service.overridePriority(req.params.id, req.user!.userId, req.body.priority, req.body.reason);
  sendResponse(res, { message: "Priority updated", data });
});

export const cancelByStaff = catchAsync(async (req, res) => {
  const data = await service.cancelRequest(
    { id: req.params.id },
    { userId: req.user!.userId },
    { reason: req.body.reason, isFalseAlarm: req.body.isFalseAlarm },
  );
  sendResponse(res, { message: "Request cancelled", data });
});

export const my = catchAsync(async (req, res) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, meta } = await service.myHistory(req.user!.userId, page, limit);
  sendResponse(res, { message: "Your requests", data: items, meta });
});

export const feedback = catchAsync(async (req, res) => {
  const data = await service.submitFeedback(req.params.id, req.user!.userId, req.body.rating, req.body.feedback);
  sendResponse(res, { message: "Thank you for your feedback", data });
});

