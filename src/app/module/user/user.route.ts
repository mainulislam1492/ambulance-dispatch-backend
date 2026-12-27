import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import { authLimiter, uploadLimiter } from "../../middleware/rateLimiter";
import { imageUpload, verifyUploadedFile } from "../../middleware/upload";
import * as c from "./user.controller";
import * as v from "./user.validation";

const router = Router();
router.patch("/me", auth(), validateRequest(v.updateProfileSchema), c.updateProfile);
router.post("/me/avatar", auth(), uploadLimiter, imageUpload, verifyUploadedFile, c.uploadAvatar);
router.put("/me/medical", auth(Role.PATIENT), validateRequest(v.medicalSchema), c.upsertMedical);
router.patch("/me/password", auth(), authLimiter, validateRequest(v.changePasswordSchema), c.changePassword);
export const userRoutes = router;
