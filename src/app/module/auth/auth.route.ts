import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { authLimiter, otpLimiter } from "../../middleware/rateLimiter";
import * as controller from "./auth.controller";
import { loginSchema, registerSchema, resendOtpSchema, verifyOtpSchema } from "./auth.validation";

const router = Router();

router.post("/register", authLimiter, validateRequest(registerSchema), controller.register);
router.post("/verify-otp", otpLimiter, validateRequest(verifyOtpSchema), controller.verifyOtp);
router.post("/resend-otp", otpLimiter, validateRequest(resendOtpSchema), controller.resendOtp);
router.post("/login", authLimiter, validateRequest(loginSchema), controller.login);
router.post("/refresh-token", authLimiter, controller.refreshToken);
// Logout works with whatever tokens are presented (even an expired access token) so a client can always sign out.
router.post("/logout", controller.logout);
router.get("/me", auth(), controller.me);

export const authRoutes = router;
