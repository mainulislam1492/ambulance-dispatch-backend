import "dotenv/config";
import { z } from "zod";

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(5000),
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().min(1),
    JWT_ACCESS_SECRET: z.string().min(32, "must be at least 32 characters"),
    JWT_ACCESS_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/).default("15m"),
    JWT_REFRESH_SECRET: z.string().min(32, "must be at least 32 characters"),
    JWT_REFRESH_EXPIRES_IN: z.string().regex(/^\d+[smhd]$/).default("7d"),
    OTP_HMAC_SECRET: z.string().min(32, "must be at least 32 characters"),
    BCRYPT_SALT_ROUNDS: z.coerce.number().int().min(10).max(14).default(10),
    CORS_ORIGINS: z.string().default("http://localhost:3000"),
    COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),
    SMTP_HOST: optionalString,
    SMTP_PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional()),
    SMTP_USER: optionalString,
    SMTP_PASS: optionalString,
    MAIL_FROM: optionalString,
    CLOUDINARY_CLOUD_NAME: optionalString,
    CLOUDINARY_API_KEY: optionalString,
    CLOUDINARY_API_SECRET: optionalString,
    BKASH_BASE_URL: optionalString,
    BKASH_APP_KEY: optionalString,
    BKASH_APP_SECRET: optionalString,
    BKASH_USERNAME: optionalString,
    BKASH_PASSWORD: optionalString,
    BKASH_CALLBACK_URL: optionalString,
    PAYMENT_RESULT_REDIRECT_URL: optionalString,
    DISPATCH_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(3600).default(90),
  })
  .superRefine((env, ctx) => {
    // Third-party integrations are mandatory in production, optional (degraded) elsewhere.
    if (env.NODE_ENV !== "production") return;
    const required = [
      "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "MAIL_FROM",
      "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET",
      "BKASH_BASE_URL", "BKASH_APP_KEY", "BKASH_APP_SECRET", "BKASH_USERNAME", "BKASH_PASSWORD", "BKASH_CALLBACK_URL",
    ] as const;
    for (const key of required) {
      if (env[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "required in production" });
    }
    if (env.COOKIE_SAMESITE === "none" && env.CORS_ORIGINS.includes("http://")) {
      ctx.addIssue({ code: "custom", path: ["CORS_ORIGINS"], message: "must use https origins when COOKIE_SAMESITE=none" });
    }
  });

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const details = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  // eslint-disable-next-line no-console
  console.error(`Invalid environment configuration:\n${details}`);
  process.exit(1);
}
const env = parsed.data;

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400 } as const;
const toSeconds = (v: string) => Number(v.slice(0, -1)) * UNIT_SECONDS[v.slice(-1) as keyof typeof UNIT_SECONDS];

export const config = {
  nodeEnv: env.NODE_ENV,
  isProd: env.NODE_ENV === "production",
  isTest: env.NODE_ENV === "test",
  port: env.PORT,
  trustProxy: env.TRUST_PROXY,
  databaseUrl: env.DATABASE_URL,
  redisUrl: env.REDIS_URL,
  jwt: {
    accessSecret: env.JWT_ACCESS_SECRET,
    accessTtlSeconds: toSeconds(env.JWT_ACCESS_EXPIRES_IN),
    refreshSecret: env.JWT_REFRESH_SECRET,
    refreshTtlSeconds: toSeconds(env.JWT_REFRESH_EXPIRES_IN),
  },
  otpHmacSecret: env.OTP_HMAC_SECRET,
  bcryptSaltRounds: env.BCRYPT_SALT_ROUNDS,
  corsOrigins: env.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean),
  cookieSameSite: env.COOKIE_SAMESITE,
  smtp: { host: env.SMTP_HOST, port: env.SMTP_PORT, user: env.SMTP_USER, pass: env.SMTP_PASS, from: env.MAIL_FROM },
  cloudinary: { cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET },
  bkash: {
    baseUrl: env.BKASH_BASE_URL?.replace(/\/+$/, ""),
    appKey: env.BKASH_APP_KEY,
    appSecret: env.BKASH_APP_SECRET,
    username: env.BKASH_USERNAME,
    password: env.BKASH_PASSWORD,
    callbackUrl: env.BKASH_CALLBACK_URL,
    resultRedirectUrl: env.PAYMENT_RESULT_REDIRECT_URL,
  },
  dispatchTimeoutSeconds: env.DISPATCH_TIMEOUT_SECONDS,
} as const;

export type AppConfig = typeof config;
