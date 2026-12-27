import { Router } from "express";
import { Role } from "@prisma/client";
import { auth, optionalAuth } from "../../middleware/checkAuth";
import { emergencyCreateLimiter, trackingLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateRequest";
import * as c from "./emergency.controller";
import * as v from "./emergency.validation";

const router = Router();
const staff = [Role.DISPATCHER, Role.ADMIN];

// ---- Public (guest or logged-in) ----
router.get("/types", c.types);
router.post("/", emergencyCreateLimiter, optionalAuth, validateRequest(v.createEmergencySchema), c.create);
router.get("/track/:trackingCode", trackingLimiter, validateRequest(v.trackSchema), c.track);
router.patch("/track/:trackingCode/cancel", trackingLimiter, validateRequest(v.publicCancelSchema), c.cancelByCode);

// ---- Patient (static path before /:id) ----
router.get("/my", auth(Role.PATIENT), validateRequest(v.myHistorySchema), c.my);

// ---- Dispatcher / Admin ----
router.get("/", auth(...staff), validateRequest(v.listEmergenciesSchema), c.list);
router.get("/:id", auth(...staff), validateRequest(v.idParam), c.detail);
router.patch("/:id/priority", auth(...staff), validateRequest(v.overridePrioritySchema), c.overridePriority);
router.patch("/:id/cancel", auth(...staff), validateRequest(v.staffCancelSchema), c.cancelByStaff);

// ---- Patient feedback ----
router.post("/:id/feedback", auth(Role.PATIENT), validateRequest(v.feedbackSchema), c.feedback);

export const emergencyRoutes = router;
