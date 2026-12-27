import { z } from "zod";
import { AmbulanceType, PaymentStatus, Priority, Role, UserStatus } from "@prisma/client";
import { paginationQuery } from "../../utils/pagination";
import { passwordRule, phoneRule } from "../auth/auth.validation";
import { SPECIALTIES } from "../hospital/hospital.validation";
import { settingsSchema } from "./settings.service";
import { DEFAULT_TEMPLATES } from "../notification/notification.service";

const uuid = z.string().uuid();
const idParam = z.object({ params: z.object({ id: uuid }) });

// ---- users ----
export const listUsersSchema = z.object({
  query: z.object({
    ...paginationQuery,
    role: z.nativeEnum(Role).optional(),
    status: z.nativeEnum(UserStatus).optional(),
    q: z.string().trim().min(3).max(80).optional(),
  }),
});
export const createUserSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: phoneRule.optional(),
    password: passwordRule,
    role: z.enum(["DISPATCHER", "ADMIN"]), // drivers and hospital staff are created via /drivers and /hospitals
  }).strict(),
});
export const userStatusSchema = z.object({ params: z.object({ id: uuid }), body: z.object({ status: z.nativeEnum(UserStatus) }).strict() });
export const userRoleSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ role: z.enum(["PATIENT", "DISPATCHER", "ADMIN"]) }).strict(),
});

// ---- emergency types ----
const typeBody = {
  name: z.string().trim().min(2).max(80),
  defaultPriority: z.nativeEnum(Priority),
  requiredAmbulanceType: z.nativeEnum(AmbulanceType).nullable(),
  requiredSpecialty: z.enum(SPECIALTIES).nullable(),
  isActive: z.boolean(),
};
export const createTypeSchema = z.object({
  body: z.object({ ...typeBody, requiredAmbulanceType: typeBody.requiredAmbulanceType.default(null), requiredSpecialty: typeBody.requiredSpecialty.default(null), isActive: typeBody.isActive.default(true) }).strict(),
});
export const updateTypeSchema = z.object({ params: z.object({ id: uuid }), body: z.object(typeBody).partial().strict() });
export const typeIdSchema = idParam;

// ---- settings / templates ----
export const updateSettingsSchema = z.object({
  body: settingsSchema.partial().strict().refine((b) => Object.keys(b).length > 0, "Provide at least one setting"),
});
const templateKey = z.enum(Object.keys(DEFAULT_TEMPLATES) as [keyof typeof DEFAULT_TEMPLATES, ...(keyof typeof DEFAULT_TEMPLATES)[]]);
export const upsertTemplateSchema = z.object({
  params: z.object({ key: templateKey }),
  body: z.object({ title: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(500) }).strict(),
});
export const templateKeySchema = z.object({ params: z.object({ key: templateKey }) });

// ---- audit logs / payments / reports ----
export const auditLogsSchema = z.object({
  query: z.object({
    ...paginationQuery,
    actorId: uuid.optional(),
    action: z.string().trim().min(1).max(60).optional(),
    entity: z.string().trim().min(1).max(60).optional(),
    entityId: z.string().trim().min(1).max(60).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }),
});
export const paymentsListSchema = z.object({ query: z.object({ ...paginationQuery, status: z.nativeEnum(PaymentStatus).optional() }) });

const MAX_RANGE_MS = 366 * 24 * 3600 * 1000;
export const reportRangeSchema = z.object({
  query: z
    .object({ from: z.coerce.date().optional(), to: z.coerce.date().optional(), granularity: z.enum(["day", "week", "month"]).default("day") })
    .transform((q) => {
      const to = q.to ?? new Date();
      const from = q.from ?? new Date(to.getTime() - 30 * 24 * 3600 * 1000);
      return { from, to, granularity: q.granularity };
    })
    .refine((q) => q.from < q.to, "from must be before to")
    .refine((q) => q.to.getTime() - q.from.getTime() <= MAX_RANGE_MS, "Date range cannot exceed 366 days"),
});
