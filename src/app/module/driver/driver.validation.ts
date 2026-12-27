import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { passwordRule, phoneRule } from "../auth/auth.validation";

const uuid = z.string().uuid();
const licenseNo = z.string().trim().toUpperCase().min(4).max(30).regex(/^[A-Z0-9\-\/ ]+$/, "Invalid licence number");

export const createDriverSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: phoneRule,
    password: passwordRule,
    licenseNo,
    ambulanceId: uuid.optional(),
  }).strict(),
});
export const updateDriverSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ name: z.string().trim().min(2).max(80), phone: phoneRule, licenseNo }).partial().strict(),
});
export const driverIdSchema = z.object({ params: z.object({ id: uuid }) });
export const listDriversSchema = z.object({ query: z.object(paginationQuery) });
export const assignAmbulanceSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ ambulanceId: uuid.nullable() }).strict(),
});
