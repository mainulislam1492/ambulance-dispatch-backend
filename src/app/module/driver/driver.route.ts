import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { uploadLimiter } from "../../middleware/rateLimiter";
import { imageUpload, verifyUploadedFile } from "../../middleware/upload";
import * as c from "./driver.controller";
import * as v from "./driver.validation";

const router = Router();
router.post("/", auth(Role.ADMIN), validateRequest(v.createDriverSchema), c.create);
router.get("/", auth(Role.ADMIN), validateRequest(v.listDriversSchema), c.list);
router.get("/:id", auth(Role.ADMIN), validateRequest(v.driverIdSchema), c.get);
router.patch("/:id", auth(Role.ADMIN), validateRequest(v.updateDriverSchema), c.update);
router.patch("/:id/assign-ambulance", auth(Role.ADMIN), validateRequest(v.assignAmbulanceSchema), c.assignAmbulance);
router.post("/:id/license", auth(Role.ADMIN, Role.DRIVER), uploadLimiter, validateRequest(v.driverIdSchema), imageUpload, verifyUploadedFile, c.uploadLicense);
export const driverRoutes = router;
