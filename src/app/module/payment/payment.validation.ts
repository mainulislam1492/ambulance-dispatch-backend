import { z } from "zod";
import { TRACKING_CODE_REGEX } from "../emergency/emergency.helpers";

export const createPaymentSchema = z.object({
  body: z.object({ trackingCode: z.string().trim().toUpperCase().regex(TRACKING_CODE_REGEX, "Invalid tracking code") }).strict(),
});
export const callbackSchema = z.object({
  query: z.object({
    paymentID: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_\-]+$/),
    status: z.enum(["success", "failure", "cancel"]),
  }),
});
export const requestIdSchema = z.object({ params: z.object({ requestId: z.string().uuid() }) });
