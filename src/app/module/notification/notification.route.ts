import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import * as controller from "./notification.controller";
import { listNotificationsSchema, markReadSchema } from "./notification.validation";

const router = Router();

router.get("/", auth(), validateRequest(listNotificationsSchema), controller.listMine);
router.patch("/read-all", auth(), controller.markAllRead);
router.patch("/:id/read", auth(), validateRequest(markReadSchema), controller.markRead);

export const notificationRoutes = router;
