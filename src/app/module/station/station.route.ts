import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import * as c from "./station.controller";
import * as v from "./station.validation";

const router = Router();
router.use(auth(Role.ADMIN));
router.get("/", c.list);
router.post("/", validateRequest(v.createStationSchema), c.create);
router.get("/:id", validateRequest(v.stationIdSchema), c.get);
router.patch("/:id", validateRequest(v.updateStationSchema), c.update);
router.delete("/:id", validateRequest(v.stationIdSchema), c.remove);
export const stationRoutes = router;
