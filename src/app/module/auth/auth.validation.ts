import { z } from "zod";

const email = z.string().trim().toLowerCase().email().max(254);
// bcrypt only uses the first 72 bytes, so cap the length instead of silently truncating.
export const passwordRule = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(72, "Password must be at most 72 characters")
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/\d/, "Password must contain a number");

export const phoneRule = z.string().trim().regex(/^(?:\+8801|01)[3-9]\d{8}$/, "Invalid Bangladeshi mobile number");

export const registerSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(80),
    email,
    phone: phoneRule.optional(),
    password: passwordRule,
  }).strict(),
});

export const verifyOtpSchema = z.object({
  body: z.object({ email, otp: z.string().regex(/^\d{6}$/, "OTP must be 6 digits") }).strict(),
});

export const resendOtpSchema = z.object({ body: z.object({ email }).strict() });

export const loginSchema = z.object({
  body: z.object({ email, password: z.string().min(1).max(72) }).strict(),
});
