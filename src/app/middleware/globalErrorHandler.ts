import { ErrorRequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import jwt from "jsonwebtoken";
import multer from "multer";
import { config } from "../config";
import { ApiError } from "../utils/ApiError";
import { logger } from "../utils/logger";

interface Normalised {
  statusCode: number;
  message: string;
  errors: unknown[];
}

const normalise = (err: unknown): Normalised => {
  if (err instanceof ApiError) return { statusCode: err.statusCode, message: err.message, errors: err.errors };
  if (err instanceof ZodError) {
    return {
      statusCode: 400,
      message: "Validation failed",
      errors: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
    };
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return { statusCode: 409, message: "A record with these details already exists", errors: [] };
    if (err.code === "P2025") return { statusCode: 404, message: "Record not found", errors: [] };
    if (err.code === "P2003") return { statusCode: 409, message: "Operation conflicts with related records", errors: [] };
    if (err.code === "P2034") return { statusCode: 409, message: "Conflicting concurrent update, please retry", errors: [] };
  }
  if (err instanceof jwt.JsonWebTokenError || err instanceof jwt.TokenExpiredError) {
    return { statusCode: 401, message: "Invalid or expired token", errors: [] };
  }
  if (err instanceof multer.MulterError) {
    return { statusCode: 400, message: err.code === "LIMIT_FILE_SIZE" ? "File too large (max 2 MB)" : err.message, errors: [] };
  }
  const e = err as { type?: string; status?: number };
  if (e?.type === "entity.too.large") return { statusCode: 413, message: "Request body too large", errors: [] };
  if (e?.type === "entity.parse.failed") return { statusCode: 400, message: "Malformed JSON body", errors: [] };
  return { statusCode: 500, message: "Internal server error", errors: [] };
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  const { statusCode, message, errors } = normalise(err);
  if (statusCode >= 500) logger.error("Unhandled error", err);
  if (res.headersSent) return;
  res.status(statusCode).json({
    success: false,
    message,
    errors,
    // Stack traces never leave the server in production.
    ...(!config.isProd && statusCode >= 500 && err instanceof Error ? { stack: err.stack } : {}),
  });
};
