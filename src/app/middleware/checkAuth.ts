import { NextFunction, Request, Response } from "express";
import { Role } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { ApiError } from "../utils/ApiError";
import { catchAsync } from "../utils/catchAsync";
import { jwtUtils } from "../utils/jwt";
import { logger } from "../utils/logger";

export const extractAccessToken = (req: Request): string | undefined => {
  const cookieToken = req.cookies?.accessToken;
  if (typeof cookieToken === "string" && cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) return header.slice(7).trim() || undefined;
  return undefined;
};

/** Fails open on a Redis outage: the blacklist only accelerates logout, the DB check below stays authoritative. */
const isBlacklisted = async (jti: string): Promise<boolean> => {
  try {
    return (await redis.exists(`bl:${jti}`)) === 1;
  } catch (err) {
    logger.warn("access-token blacklist lookup failed", err);
    return false;
  }
};

/**
 * Authentication + role check + user lookup in one middleware.
 *   auth()                          any logged-in user
 *   auth(Role.ADMIN, Role.DISPATCHER) only those roles
 */
export const auth = (...requiredRoles: Role[]) =>
  catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
    const token = extractAccessToken(req);
    if (!token) throw new ApiError(401, "You are not logged in. Please log in to access this resource.");

    const verified = jwtUtils.verifyAccessToken(token);
    if (!verified.success) throw new ApiError(401, verified.error);
    const { userId, email, name, role, jti } = verified.data;

    if (requiredRoles.length && !requiredRoles.includes(role)) {
      throw new ApiError(403, "Forbidden. You don't have permission to access this resource.");
    }
    if (jti && (await isBlacklisted(jti))) throw new ApiError(401, "Session ended. Please log in again.");

    // One PK lookup per request: blocked users, deleted users and changed roles are rejected at once.
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, role: true, status: true },
    });
    if (!user || user.email !== email || user.role !== role) {
      throw new ApiError(401, "Session is no longer valid. Please log in again.");
    }
    if (user.status === "BLOCKED") throw new ApiError(403, "Your account has been blocked. Please contact support.");

    req.user = { userId: user.id, email: user.email, name: user.name, role: user.role };
    next();
  });

/** Attaches req.user when a valid token is present, otherwise continues as a guest. */
export const optionalAuth = catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
  const token = extractAccessToken(req);
  if (token) {
    const verified = jwtUtils.verifyAccessToken(token);
    if (verified.success && !(await isBlacklisted(verified.data.jti))) {
      const user = await prisma.user.findUnique({
        where: { id: verified.data.userId },
        select: { id: true, email: true, name: true, role: true, status: true },
      });
      if (user && user.status === "ACTIVE" && user.role === verified.data.role && user.email === verified.data.email) {
        req.user = { userId: user.id, email: user.email, name: user.name, role: user.role };
      }
    }
  }
  next();
});
