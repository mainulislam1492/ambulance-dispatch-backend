import jwt, { JwtPayload as LibJwtPayload } from "jsonwebtoken";
import { Role } from "@prisma/client";
import { config } from "../config";

export interface AccessPayload {
  userId: string;
  email: string;
  name: string;
  role: Role;
  jti: string;
}
export interface RefreshPayload {
  userId: string;
  jti: string;
}

type Verified<T> = { success: true; data: T } | { success: false; error: string; expired: boolean };

const verify = <T>(token: string, secret: string): Verified<T> => {
  try {
    // Pin the algorithm: never trust the token header to pick one.
    const data = jwt.verify(token, secret, { algorithms: ["HS256"] }) as LibJwtPayload & T;
    return { success: true, data };
  } catch (err) {
    const expired = err instanceof jwt.TokenExpiredError;
    return { success: false, error: expired ? "Token expired" : "Invalid token", expired };
  }
};

export const jwtUtils = {
  signAccessToken: (payload: AccessPayload) =>
    jwt.sign(payload, config.jwt.accessSecret, { algorithm: "HS256", expiresIn: config.jwt.accessTtlSeconds }),
  signRefreshToken: (payload: RefreshPayload) =>
    jwt.sign(payload, config.jwt.refreshSecret, { algorithm: "HS256", expiresIn: config.jwt.refreshTtlSeconds }),
  verifyAccessToken: (token: string) => verify<AccessPayload & LibJwtPayload>(token, config.jwt.accessSecret),
  verifyRefreshToken: (token: string) => verify<RefreshPayload & LibJwtPayload>(token, config.jwt.refreshSecret),
};
