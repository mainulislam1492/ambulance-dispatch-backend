import rateLimit, { Options } from "express-rate-limit";
import { RedisReply, default as RedisStore } from "rate-limit-redis";
import { Request } from "express";
import { redis } from "../lib/redis";
import { config } from "../config";
import { ApiError } from "../utils/ApiError";

interface LimiterOptions {
  prefix: string;
  windowMs: number;
  max: number;
  message?: string;
  keyGenerator?: Options["keyGenerator"];
}

const makeLimiter = ({ prefix, windowMs, max, message, keyGenerator }: LimiterOptions) =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => config.isTest,
    passOnStoreError: true, // a Redis outage must not take the emergency line down
    keyGenerator,
    store: new RedisStore({
      prefix: `rl:${prefix}:`,
      sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
    }),
    handler: (_req, _res, next) => next(new ApiError(429, message ?? "Too many requests. Please try again later.")),
  });

const MIN = 60 * 1000;
const ipOf = (req: Request) => req.ip ?? "unknown";
const emailOf = (req: Request) => (typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "");

// Rate limit plan (spec section 9)
export const globalLimiter = makeLimiter({ prefix: "global", windowMs: 15 * MIN, max: 100 });
export const authLimiter = makeLimiter({
  prefix: "auth", windowMs: 15 * MIN, max: 10, message: "Too many attempts. Please try again in a few minutes.",
});
export const otpLimiter = makeLimiter({
  prefix: "otp", windowMs: 10 * MIN, max: 5, message: "Too many OTP requests. Please try again later.",
  keyGenerator: (req) => `${ipOf(req)}|${emailOf(req)}`,
});
export const emergencyCreateLimiter = makeLimiter({
  prefix: "emergency-create", windowMs: 10 * MIN, max: 100, message: "Too many emergency requests from this address.",
});

// Additional limits for other abusable public / expensive routes
export const trackingLimiter = makeLimiter({
  prefix: "tracking", windowMs: 10 * MIN, max: 60, message: "Too many tracking lookups. Please slow down.",
});
export const paymentLimiter = makeLimiter({ prefix: "payment", windowMs: 10 * MIN, max: 20 });
export const uploadLimiter = makeLimiter({ prefix: "upload", windowMs: 10 * MIN, max: 15 });
