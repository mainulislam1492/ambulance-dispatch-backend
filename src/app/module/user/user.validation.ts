import { z } from "zod";
import { passwordRule, phoneRule } from "../auth/auth.validation";

const list = z.array(z.string().trim().min(1).max(60)).max(20);
export const updateProfileSchema = z.object({
  body: z.object({ name: z.string().trim().min(2).max(80), phone: phoneRule }).partial().strict()
    .refine((b) => Object.keys(b).length > 0, "Provide at least one field"),
});
export const medicalSchema = z.object({
  body: z.object({
    bloodGroup: z.enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]).nullable(),
    allergies: list,
    chronicConditions: list,
    emergencyContactName: z.string().trim().max(80).nullable(),
    emergencyContactPhone: phoneRule.nullable(),
  }).partial().strict(),
});
export const changePasswordSchema = z.object({
  body: z.object({ currentPassword: z.string().min(1).max(72), newPassword: passwordRule }).strict(),
});
