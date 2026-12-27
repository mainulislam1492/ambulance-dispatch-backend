import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { uploadLimiter } from "../../middleware/rateLimiter";
import { documentUpload, verifyUploadedFile } from "../../middleware/upload";
import * as c from "./ambulance.controller";
import * as v from "./ambulance.validation";

const router = Router();

// Driver self-service (static "me" paths before /:id)
router.patch("/me/availability", auth(Role.DRIVER), validateRequest(v.availabilitySchema), c.availability);
router.patch("/me/location", auth(Role.DRIVER), validateRequest(v.locationSchema), c.location);

router.post("/", auth(Role.ADMIN), validateRequest(v.createAmbulanceSchema), c.create);
router.get("/", auth(Role.ADMIN, Role.DISPATCHER), validateRequest(v.listAmbulancesSchema), c.list);
router.get("/:id", auth(Role.ADMIN), validateRequest(v.ambulanceIdSchema), c.get);
router.patch("/:id", auth(Role.ADMIN), validateRequest(v.updateAmbulanceSchema), c.update);
router.delete("/:id", auth(Role.ADMIN), validateRequest(v.ambulanceIdSchema), c.remove);
router.post("/:id/documents", auth(Role.ADMIN), uploadLimiter, validateRequest(v.ambulanceIdSchema), documentUpload, verifyUploadedFile, c.uploadDocument);

export const ambulanceRoutes = router;
