import { NextFunction, Request, Response } from "express";
import { config } from "../config";
import { ApiError } from "../utils/ApiError";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF defence in depth for cookie-based auth: a state-changing request that carries an
 * Origin header must come from an allow-listed origin. (Together with SameSite cookies,
 * strict CORS and JSON-only bodies.) Non-browser clients send no Origin and are unaffected.
 */
export const originGuard = (req: Request, _res: Response, next: NextFunction) => {
  if (SAFE_METHODS.has(req.method)) return next();
  const origin = req.headers.origin;
  if (origin && !config.corsOrigins.includes(origin)) return next(new ApiError(403, "Origin not allowed"));
  next();
};
