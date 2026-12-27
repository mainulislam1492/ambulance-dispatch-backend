import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import * as c from "./dispatch.controller";
import * as v from "./dispatch.validation";

const router = Router();
const control = [Role.DISPATCHER, Role.ADMIN];

// Driver (static "my" paths first so they are never captured by /:id routes)
router.get("/my/current", auth(Role.DRIVER), c.current);
router.get("/my/history", auth(Role.DRIVER), validateRequest(v.historySchema), c.history);

// Dispatcher / admin
router.get("/:requestId/candidates", auth(...control), validateRequest(v.candidatesSchema), c.candidates);
router.post("/:requestId/assign", auth(...control), validateRequest(v.assignSchema), c.assign);
router.post("/:requestId/auto", auth(...control), validateRequest(v.requestIdParam), c.auto);
router.post("/:requestId/reassign", auth(...control), validateRequest(v.reassignSchema), c.reassign);

// Driver actions on a dispatch
router.post("/:id/accept", auth(Role.DRIVER), validateRequest(v.dispatchIdParam), c.accept);
router.post("/:id/reject", auth(Role.DRIVER), validateRequest(v.rejectSchema), c.reject);
router.patch("/:id/status", auth(Role.DRIVER), validateRequest(v.tripStatusSchema), c.updateStatus);
router.patch("/:id/hospital", auth(Role.DRIVER, ...control), validateRequest(v.selectHospitalSchema), c.selectHospital);

export const dispatchRoutes = router;
