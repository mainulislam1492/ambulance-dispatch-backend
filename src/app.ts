import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./app/config";
import { prisma } from "./app/lib/prisma";
import { redis } from "./app/lib/redis";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { originGuard } from "./app/middleware/originGuard";
import { globalLimiter } from "./app/middleware/rateLimiter";
import { apiRouter } from "./app/routes";
import { ApiError } from "./app/utils/ApiError";

export const app = express();

app.disable("x-powered-by");
app.set("trust proxy", config.trustProxy); // must match the real proxy count, or client IPs (and rate limits) can be spoofed

app.use(helmet());
app.use(
  cors({
    origin: (origin, cb) =>
      !origin || config.corsOrigins.includes(origin) ? cb(null, true) : cb(new ApiError(403, "Origin not allowed")),
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    maxAge: 600,
  }),
);

app.get("/", (_req, res) => {
  res.json({
    success: true,
    message: "Ambulance Dispatch API is running",
    version: "v1",
  });
});

// Liveness / readiness (outside the global rate limit so orchestrators are never throttled).
app.get("/health", (_req, res) => res.json({ success: true, message: "ok" }));
app.get("/ready", async (_req, res) => {
  try {
    await Promise.all([prisma.$queryRaw`SELECT 1`, redis.ping()]);
    res.json({ success: true, message: "ready" });
  } catch {
    res.status(503).json({ success: false, message: "not ready" });
  }
});

app.use(globalLimiter);
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use(originGuard);

app.use("/api/v1", apiRouter);

app.use(notFound);
app.use(globalErrorHandler);
export default app;