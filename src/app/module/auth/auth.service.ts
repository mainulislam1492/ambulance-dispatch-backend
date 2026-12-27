import bcrypt from "bcryptjs";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { escapeHtml, sendMail } from "../../lib/mailer";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { jwtUtils } from "../../utils/jwt";
import { auditAsync } from "../../utils/audit";

const OTP_TTL = 300; // 5 min
const REG_TTL = 600; // 10 min
const OTP_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN = 60;

const keys = {
  reg: (e: string) => `reg:${e}`,
  otp: (e: string) => `otp:${e}`,
  attempts: (e: string) => `otp:attempts:${e}`,
  cooldown: (e: string) => `otp:cooldown:${e}`,
  refresh: (userId: string, jti: string) => `refresh:${userId}:${jti}`,
  refreshSet: (userId: string) => `refresh:user:${userId}`,
  blacklist: (jti: string) => `bl:${jti}`,
};

// The OTP is stored as an HMAC, never in clear text, and compared in constant time.
const hashOtp = (email: string, otp: string) => createHmac("sha256", config.otpHmacSecret).update(`${email}:${otp}`).digest("hex");
const safeEqualHex = (a: string, b: string) => {
  const ab = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};
const generateOtp = () => String(randomInt(0, 1_000_000)).padStart(6, "0");

// Compared against when the email is unknown so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", config.bcryptSaltRounds);

export const userSelect = {
  id: true, name: true, email: true, phone: true, role: true, status: true, avatarUrl: true, createdAt: true,
} as const;

const sendOtpEmail = (email: string, name: string, otp: string) =>
  sendMail(
    email,
    "Your verification code",
    `<p>Hello ${escapeHtml(name)},</p><p>Your verification code is <b style="font-size:20px">${otp}</b>. It expires in 5 minutes.</p><p>If you did not request this, ignore this email.</p>`,
    `OTP=${otp}`,
  );

// ---------------- Registration ----------------

export const register = async (input: { name: string; email: string; phone?: string; password: string }) => {
  const exists = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (exists) throw new ApiError(409, "An account with this email already exists");

  // Atomic cooldown claim: also stops anyone using this endpoint to e-mail-bomb an address.
  const claimed = await redis.set(keys.cooldown(input.email), "1", "EX", RESEND_COOLDOWN, "NX");
  if (!claimed) throw new ApiError(429, "Please wait before requesting another code");

  const passwordHash = await bcrypt.hash(input.password, config.bcryptSaltRounds);
  const otp = generateOtp();
  await redis
    .multi()
    .set(keys.reg(input.email), JSON.stringify({ name: input.name, email: input.email, phone: input.phone ?? null, passwordHash }), "EX", REG_TTL)
    .set(keys.otp(input.email), hashOtp(input.email, otp), "EX", OTP_TTL)
    .del(keys.attempts(input.email))
    .exec();

  sendOtpEmail(input.email, input.name, otp);
  return { email: input.email, expiresInSeconds: OTP_TTL };
};

export const resendOtp = async (email: string) => {
  const raw = await redis.get(keys.reg(email));
  if (!raw) throw new ApiError(400, "No pending registration found. Please register again.");

  const claimed = await redis.set(keys.cooldown(email), "1", "EX", RESEND_COOLDOWN, "NX");
  if (!claimed) throw new ApiError(429, "Please wait before requesting another code");

  const { name } = JSON.parse(raw) as { name: string };
  const otp = generateOtp();
  // The attempts counter is intentionally NOT reset here, otherwise resending would grant unlimited guesses.
  await redis.set(keys.otp(email), hashOtp(email, otp), "EX", OTP_TTL);
  sendOtpEmail(email, name, otp);
  return { email, expiresInSeconds: OTP_TTL };
};

export const verifyOtp = async (email: string, otp: string) => {
  // Count the attempt BEFORE comparing (atomic INCR) so parallel guesses cannot exceed the cap.
  const attempts = await redis.incr(keys.attempts(email));
  if (attempts === 1) await redis.expire(keys.attempts(email), OTP_TTL);
  if (attempts > OTP_MAX_ATTEMPTS) throw new ApiError(429, "Too many incorrect attempts. Request a new code later.");

  const stored = await redis.get(keys.otp(email));
  if (!stored) throw new ApiError(400, "Code expired or invalid. Please request a new one.");
  if (!safeEqualHex(stored, hashOtp(email, otp))) {
    throw new ApiError(400, `Invalid code. ${Math.max(0, OTP_MAX_ATTEMPTS - attempts)} attempt(s) left.`);
  }

  // Single use: only the caller whose DEL actually removed the key may continue.
  if ((await redis.del(keys.otp(email))) !== 1) throw new ApiError(400, "Code already used");

  const raw = await redis.get(keys.reg(email));
  if (!raw) throw new ApiError(400, "Registration expired. Please register again.");
  const reg = JSON.parse(raw) as { name: string; email: string; phone: string | null; passwordHash: string };

  const user = await prisma.user.create({
    data: { name: reg.name, email: reg.email, phone: reg.phone, passwordHash: reg.passwordHash, role: Role.PATIENT },
    select: userSelect,
  });
  await redis.del(keys.reg(email), keys.attempts(email));

  sendMail(
    user.email,
    "Welcome to the Emergency Ambulance Dispatch System",
    `<p>Welcome, ${escapeHtml(user.name)}!</p><p>Your account is verified and ready to use.</p>`,
  );
  auditAsync({ actorId: user.id, action: "USER_REGISTERED", entity: "User", entityId: user.id });
  return user;
};

// ---------------- Tokens ----------------

const issueTokens = async (user: { id: string; email: string; name: string; role: Role }) => {
  const accessToken = jwtUtils.signAccessToken({ userId: user.id, email: user.email, name: user.name, role: user.role, jti: randomUUID() });
  const refreshJti = randomUUID();
  const refreshToken = jwtUtils.signRefreshToken({ userId: user.id, jti: refreshJti });
  const ttl = config.jwt.refreshTtlSeconds;
  await redis
    .multi()
    .set(keys.refresh(user.id, refreshJti), "1", "EX", ttl)
    .sadd(keys.refreshSet(user.id), refreshJti) // index so "revoke all" is O(sessions), not a keyspace SCAN
    .expire(keys.refreshSet(user.id), ttl)
    .exec();
  return { accessToken, refreshToken };
};

export const revokeAllRefreshTokens = async (userId: string) => {
  const jtis = await redis.smembers(keys.refreshSet(userId));
  const toDelete = [...jtis.map((j) => keys.refresh(userId, j)), keys.refreshSet(userId)];
  await redis.del(...toDelete);
};

export const login = async (email: string, password: string) => {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...userSelect, passwordHash: true },
  });
  const ok = await bcrypt.compare(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new ApiError(401, "Invalid email or password");
  if (user.status === "BLOCKED") throw new ApiError(403, "Your account has been blocked. Please contact support.");

  const tokens = await issueTokens(user);
  const { passwordHash: _omit, ...safeUser } = user;
  return { user: safeUser, ...tokens };
};

export const refresh = async (refreshToken: string | undefined) => {
  if (!refreshToken) throw new ApiError(401, "Refresh token missing");
  const verified = jwtUtils.verifyRefreshToken(refreshToken);
  if (!verified.success) throw new ApiError(401, verified.error);
  const { userId, jti } = verified.data;

  // Rotation: the old jti must exist and is consumed atomically (DEL returns 1 for exactly one caller).
  const consumed = await redis.del(keys.refresh(userId, jti));
  if (consumed !== 1) {
    // A refresh token that was already used (or revoked) is being replayed: assume theft, kill every session.
    await revokeAllRefreshTokens(userId);
    auditAsync({ actorId: userId, action: "REFRESH_TOKEN_REUSE_DETECTED", entity: "User", entityId: userId });
    throw new ApiError(401, "Session invalid. Please log in again.");
  }
  await redis.srem(keys.refreshSet(userId), jti);

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true, role: true, status: true } });
  if (!user) throw new ApiError(401, "Session invalid. Please log in again.");
  if (user.status === "BLOCKED") {
    await revokeAllRefreshTokens(userId);
    throw new ApiError(403, "Your account has been blocked. Please contact support.");
  }
  return issueTokens(user);
};

export const logout = async (refreshToken?: string, accessToken?: string) => {
  if (refreshToken) {
    const v = jwtUtils.verifyRefreshToken(refreshToken);
    if (v.success) {
      await redis.multi().del(keys.refresh(v.data.userId, v.data.jti)).srem(keys.refreshSet(v.data.userId), v.data.jti).exec();
    }
  }
  if (accessToken) {
    const v = jwtUtils.verifyAccessToken(accessToken);
    if (v.success && v.data.jti && v.data.exp) {
      const remaining = v.data.exp - Math.floor(Date.now() / 1000);
      if (remaining > 0) await redis.set(keys.blacklist(v.data.jti), "1", "EX", remaining); // immediate revocation
    }
  }
};

export const getMe = async (userId: string) => {
  const me = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      ...userSelect,
      patientProfile: { select: { bloodGroup: true, allergies: true, chronicConditions: true, emergencyContactName: true, emergencyContactPhone: true } },
      driver: { select: { id: true, licenseNo: true, licenseImageUrl: true, ambulance: { select: { id: true, plateNumber: true, type: true, status: true } } } },
      hospital: { select: { id: true, name: true, isVerified: true } },
    },
  });
  if (!me) throw new ApiError(404, "User not found");
  return me;
};
