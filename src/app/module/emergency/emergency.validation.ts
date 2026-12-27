import { z } from "zod";
import { EmergencyStatus, Priority } from "@prisma/client";
import { paginationQuery } from "../../utils/pagination";
import { phoneRule } from "../auth/auth.validation";
import { normalisePhone, TRACKING_CODE_REGEX } from "./emergency.helpers";

const uuid = z.string().uuid();
const trackingCode = z.string().trim().toUpperCase().regex(TRACKING_CODE_REGEX, "Invalid tracking code");

const csvEnum = <T extends Record<string, string>>(e: T) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v.split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) : undefined))
    .pipe(z.array(z.nativeEnum(e)).max(10).optional());

export const createEmergencySchema = z.object({
  body: z.object({
    callerName: z.string().trim().min(2).max(80),
    callerPhone: phoneRule.transform(normalisePhone),
    emergencyTypeId: uuid,
    patientCount: z.number().int().min(1).max(20).default(1),
    notes: z.string().trim().max(500).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    address: z.string().trim().max(255).optional(),
  }).strict(),
});

export const trackSchema = z.object({ params: z.object({ trackingCode }) });
export const publicCancelSchema = z.object({
  params: z.object({ trackingCode }),
  body: z.object({ reason: z.string().trim().min(3).max(300).optional() }).strict(),
});

export const listEmergenciesSchema = z.object({
  query: z.object({
    ...paginationQuery,
    status: csvEnum(EmergencyStatus),
    priority: csvEnum(Priority),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }),
});
export const myHistorySchema = z.object({ query: z.object(paginationQuery) });
export const idParam = z.object({ params: z.object({ id: uuid }) });
export const overridePrioritySchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ priority: z.nativeEnum(Priority), reason: z.string().trim().min(3).max(300) }).strict(),
});
export const staffCancelSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ reason: z.string().trim().min(3).max(300), isFalseAlarm: z.boolean().default(false) }).strict(),
});
export const feedbackSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ rating: z.number().int().min(1).max(5), feedback: z.string().trim().max(500).optional() }).strict(),
});
