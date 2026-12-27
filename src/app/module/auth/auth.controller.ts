import { CookieOptions, Response } from "express";
import { config } from "../../config";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { extractAccessToken } from "../../middleware/checkAuth";
import * as service from "./auth.service";

const base: CookieOptions = {
  httpOnly: true,
  secure: config.isProd || config.cookieSameSite === "none",
  sameSite: config.cookieSameSite,
};
const accessCookie: CookieOptions = { ...base, path: "/", maxAge: config.jwt.accessTtlSeconds * 1000 };
const refreshCookie: CookieOptions = { ...base, path: "/api/v1/auth", maxAge: config.jwt.refreshTtlSeconds * 1000 };

const setAuthCookies = (res: Response, accessToken: string, refreshToken: string) => {
  res.cookie("accessToken", accessToken, accessCookie);
  res.cookie("refreshToken", refreshToken, refreshCookie);
};

export const register = catchAsync(async (req, res) => {
  const data = await service.register(req.body);
  sendResponse(res, { statusCode: 201, message: "Verification code sent to your email", data });
});

export const verifyOtp = catchAsync(async (req, res) => {
  const user = await service.verifyOtp(req.body.email, req.body.otp);
  sendResponse(res, { statusCode: 201, message: "Account verified and created", data: user });
});

export const resendOtp = catchAsync(async (req, res) => {
  const data = await service.resendOtp(req.body.email);
  sendResponse(res, { message: "A new verification code has been sent", data });
});

export const login = catchAsync(async (req, res) => {
  const { user, accessToken, refreshToken } = await service.login(req.body.email, req.body.password);
  setAuthCookies(res, accessToken, refreshToken);
  sendResponse(res, { message: "Login successful", data: { user, accessToken } });
});

export const refreshToken = catchAsync(async (req, res) => {
  try {
    const tokens = await service.refresh(req.cookies?.refreshToken);
    setAuthCookies(res, tokens.accessToken, tokens.refreshToken);
    sendResponse(res, { message: "Token refreshed", data: { accessToken: tokens.accessToken } });
  } catch (err) {
    res.clearCookie("refreshToken", { ...base, path: refreshCookie.path });
    throw err;
  }
});

export const logout = catchAsync(async (req, res) => {
  await service.logout(req.cookies?.refreshToken, extractAccessToken(req));
  res.clearCookie("accessToken", { ...base, path: accessCookie.path });
  res.clearCookie("refreshToken", { ...base, path: refreshCookie.path });
  sendResponse(res, { message: "Logged out" });
});

export const me = catchAsync(async (req, res) => {
  sendResponse(res, { message: "Profile retrieved", data: await service.getMe(req.user!.userId) });
});
