import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { ApiError } from "../../utils/ApiError";
import * as service from "./dispatch.service";
import { TripStatus } from "./dispatch.service";

export const candidates = catchAsync(async (req, res) => {
  const limit = (req.query as unknown as { limit: number }).limit;
  const data = await service.getCandidatesForRequest(req.params.requestId, limit);
  sendResponse(res, { message: "Available ambulances ranked by distance", data });
});

export const assign = catchAsync(async (req, res) => {
  const data = await service.dispatchAmbulance(req.params.requestId, req.body.ambulanceId, req.user!.userId);
  sendResponse(res, { statusCode: 201, message: "Ambulance dispatched", data });
});

export const auto = catchAsync(async (req, res) => {
  const data = await service.autoDispatch(req.params.requestId, req.user!.userId);
  sendResponse(res, {
    statusCode: data.outcome === "ASSIGNED" ? 201 : 200,
    message: data.outcome === "ASSIGNED" ? "Ambulance dispatched" : "No ambulance available. Request placed in the waiting queue",
    data,
  });
});

export const reassign = catchAsync(async (req, res) => {
  const data = await service.reassign(req.params.requestId, req.user!.userId, req.body);
  sendResponse(res, { message: "Dispatch reassigned", data });
});

export const current = catchAsync(async (req, res) => {
  const data = await service.getCurrentDispatch(req.user!.userId);
  sendResponse(res, { message: data ? "Current dispatch" : "No active dispatch", data });
});

export const history = catchAsync(async (req, res) => {
  const { page, limit } = req.query as unknown as { page: number; limit: number };
  const { items, meta } = await service.getDriverHistory(req.user!.userId, page, limit);
  sendResponse(res, { message: "Trip history", data: items, meta });
});

export const accept = catchAsync(async (req, res) => {
  const data = await service.acceptDispatch(req.params.id, req.user!.userId);
  sendResponse(res, { message: "Dispatch accepted", data });
});

export const reject = catchAsync(async (req, res) => {
  const data = await service.rejectDispatch({
    dispatchId: req.params.id, driverUserId: req.user!.userId, reason: req.body.reason, outcome: "REJECTED", actorId: req.user!.userId,
  });
  sendResponse(res, { message: "Dispatch rejected. The request is being re-matched", data });
});

export const updateStatus = catchAsync(async (req, res) => {
  const status = req.body.status as TripStatus | "EN_ROUTE";
  // EN_ROUTE is simply "accept" (spec: driver updates En route, Arrived, Picked up, At hospital, Completed).
  if (status === "EN_ROUTE") {
    const data = await service.acceptDispatch(req.params.id, req.user!.userId);
    return sendResponse(res, { message: "Trip status updated", data });
  }
  if (!status) throw new ApiError(400, "status is required");
  const data = await service.updateTripStatus(req.params.id, req.user!.userId, status);
  sendResponse(res, { message: "Trip status updated", data });
});

export const selectHospital = catchAsync(async (req, res) => {
  const data = await service.selectHospital(req.params.id, req.body.hospitalId, { userId: req.user!.userId, role: req.user!.role });
  sendResponse(res, { message: "Destination hospital selected", data });
});
