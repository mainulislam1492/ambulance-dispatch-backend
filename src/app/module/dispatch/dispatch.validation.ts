import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";

const uuid = z.string().uuid();

export const candidatesSchema = z.object({
  params: z.object({ requestId: uuid }),
  query: z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) }),
});
export const requestIdParam = z.object({ params: z.object({ requestId: uuid }) });
export const assignSchema = z.object({
  params: z.object({ requestId: uuid }),
  body: z.object({ ambulanceId: uuid }).strict(),
});
export const reassignSchema = z.object({
  params: z.object({ requestId: uuid }),
  body: z.object({
    ambulanceId: uuid.optional(),
    reason: z.string().trim().min(3).max(300),
    markAmbulanceOffline: z.boolean().default(false),
  }).strict(),
});
export const dispatchIdParam = z.object({ params: z.object({ id: uuid }) });
export const rejectSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ reason: z.string().trim().min(3).max(300) }).strict(),
});
export const tripStatusSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ status: z.enum(["EN_ROUTE", "ARRIVED", "PICKED_UP", "AT_HOSPITAL", "COMPLETED"]) }).strict(),
});
export const selectHospitalSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ hospitalId: uuid }).strict(),
});
export const historySchema = z.object({ query: z.object(paginationQuery) });
