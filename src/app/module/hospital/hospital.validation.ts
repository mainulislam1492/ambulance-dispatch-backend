import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";
import { passwordRule, phoneRule } from "../auth/auth.validation";

const uuid = z.string().uuid();
export const SPECIALTIES = ["trauma", "cardiac", "burn", "pediatric", "maternity"] as const;
const specialties = z.array(z.enum(SPECIALTIES)).max(SPECIALTIES.length).transform((a) => [...new Set(a)]);
const count = z.number().int().min(0).max(10000);

const hospitalFields = {
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(3).max(255),
  phone: phoneRule.optional(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  availableBeds: count,
  icuBeds: count,
  emergencyBays: count,
  specialties,
};

export const createHospitalSchema = z.object({
  body: z.object({
    ...hospitalFields,
    availableBeds: count.default(0),
    icuBeds: count.default(0),
    emergencyBays: count.default(0),
    specialties: specialties.default([]),
    isVerified: z.boolean().default(true),
    staff: z.object({
      name: z.string().trim().min(2).max(80),
      email: z.string().trim().toLowerCase().email().max(254),
      password: passwordRule,
    }).strict(),
  }).strict(),
});
export const updateHospitalSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({ ...hospitalFields, isVerified: z.boolean(), isDiverted: z.boolean() }).partial().strict(),
});
export const hospitalIdSchema = z.object({ params: z.object({ id: uuid }) });
export const listHospitalsSchema = z.object({
  query: z.object({ ...paginationQuery, verified: z.enum(["true", "false"]).optional() }),
});
export const openHospitalsSchema = z.object({ query: z.object({ requestId: uuid.optional() }) });
export const myProfileSchema = z.object({
  body: z.object({ name: hospitalFields.name, address: hospitalFields.address, phone: phoneRule, specialties }).partial().strict(),
});
export const capacitySchema = z.object({
  body: z.object({ availableBeds: count, icuBeds: count, emergencyBays: count }).partial().strict()
    .refine((b) => Object.keys(b).length > 0, "Provide at least one capacity field"),
});
export const diversionSchema = z.object({ body: z.object({ isDiverted: z.boolean() }).strict() });
export const arrivalsSchema = z.object({ query: z.object(paginationQuery) });
export const confirmArrivalSchema = z.object({ params: z.object({ dispatchId: uuid }) });
