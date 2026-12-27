import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { paymentLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as c from "./payment.controller";
import * as v from "./payment.validation";

const router = Router();
router.post("/bkash/create", paymentLimiter, validateRequest(v.createPaymentSchema), c.create);
router.get("/bkash/callback", paymentLimiter, validateRequest(v.callbackSchema), c.callback);
router.get("/:requestId", auth(Role.PATIENT, Role.ADMIN), validateRequest(v.requestIdSchema), c.forRequest);
export const paymentRoutes = router;
