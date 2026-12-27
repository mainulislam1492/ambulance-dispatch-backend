import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { getSettings, updateSettings } from "./settings.service";
import * as s from "./admin.service";

const q = <T>(req: { query: unknown }) => req.query as T;
type Range = { from: Date; to: Date; granularity: string };

export const dashboard = catchAsync(async (_req, res) => sendResponse(res, { message: "Dashboard", data: await s.dashboard() }));

export const listUsers = catchAsync(async (req, res) => {
  const { items, meta } = await s.listUsers(req.query as never);
  sendResponse(res, { message: "Users", data: items, meta });
});
export const createUser = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "User created", data: await s.createUser(req.body, req.user!.userId) }));
export const setUserStatus = catchAsync(async (req, res) =>
  sendResponse(res, { message: "User status updated", data: await s.setUserStatus(req.params.id, req.body.status, req.user!.userId) }));
export const setUserRole = catchAsync(async (req, res) =>
  sendResponse(res, { message: "User role updated", data: await s.setUserRole(req.params.id, req.body.role, req.user!.userId) }));

export const listTypes = catchAsync(async (_req, res) => sendResponse(res, { message: "Emergency types", data: await s.listTypes() }));
export const createType = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Emergency type created", data: await s.createType(req.body, req.user!.userId) }));
export const updateType = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Emergency type updated", data: await s.updateType(req.params.id, req.body, req.user!.userId) }));
export const deleteType = catchAsync(async (req, res) => {
  await s.deleteType(req.params.id, req.user!.userId);
  sendResponse(res, { message: "Emergency type deleted" });
});

export const getSettingsHandler = catchAsync(async (_req, res) => sendResponse(res, { message: "Settings", data: await getSettings() }));
export const updateSettingsHandler = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Settings updated", data: await updateSettings(req.body, req.user!.userId) }));

export const listTemplates = catchAsync(async (_req, res) => sendResponse(res, { message: "Notification templates", data: await s.listTemplates() }));
export const upsertTemplate = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Template saved", data: await s.upsertTemplate(req.params.key, req.body, req.user!.userId) }));
export const resetTemplate = catchAsync(async (req, res) => {
  await s.resetTemplate(req.params.key, req.user!.userId);
  sendResponse(res, { message: "Template reset to default" });
});

export const auditLogs = catchAsync(async (req, res) => {
  const { items, meta } = await s.listAuditLogs(req.query as never);
  sendResponse(res, { message: "Audit logs", data: items, meta });
});
export const payments = catchAsync(async (req, res) => {
  const { items, meta } = await s.listPayments(req.query as never);
  sendResponse(res, { message: "Payments", data: items, meta });
});

export const responseTimes = catchAsync(async (req, res) => sendResponse(res, { message: "Response times", data: await s.responseTimes(q<Range>(req)) }));
export const trips = catchAsync(async (req, res) => sendResponse(res, { message: "Trips", data: await s.tripsReport(q<Range>(req)) }));
export const utilization = catchAsync(async (req, res) => sendResponse(res, { message: "Ambulance utilisation", data: await s.ambulanceUtilization(q<Range>(req)) }));
export const hospitalLoad = catchAsync(async (req, res) => sendResponse(res, { message: "Hospital load", data: await s.hospitalLoad(q<Range>(req)) }));
export const cancellations = catchAsync(async (req, res) => sendResponse(res, { message: "Cancellations", data: await s.cancellationReport(q<Range>(req)) }));
