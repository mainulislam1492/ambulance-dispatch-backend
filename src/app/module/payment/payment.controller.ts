import { config } from "../../config";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import * as s from "./payment.service";

export const create = catchAsync(async (req, res) =>
  sendResponse(res, { statusCode: 201, message: "Payment session created", data: await s.createBkashPayment(req.body.trackingCode) }));

export const callback = catchAsync(async (req, res) => {
  const { paymentID, status } = req.query as unknown as { paymentID: string; status: "success" | "failure" | "cancel" };
  const result = await s.handleBkashCallback(paymentID, status);
  if (config.bkash.resultRedirectUrl) {
    const url = new URL(config.bkash.resultRedirectUrl);
    url.searchParams.set("status", result.status);
    url.searchParams.set("trackingCode", result.trackingCode);
    return res.redirect(302, url.toString());
  }
  sendResponse(res, { message: `Payment ${result.status.toLowerCase()}`, data: result });
});

export const forRequest = catchAsync(async (req, res) =>
  sendResponse(res, { message: "Payment status", data: await s.getPaymentsForRequest(req.params.requestId, req.user!) }));
