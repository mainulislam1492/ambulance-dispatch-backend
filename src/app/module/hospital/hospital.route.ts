import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateRequest";
import * as c from "./hospital.controller";
import * as v from "./hospital.validation";

const router = Router();

router.get("/open", auth(Role.DISPATCHER, Role.DRIVER, Role.ADMIN), validateRequest(v.openHospitalsSchema), c.open);

// Hospital staff: own hospital ("me" paths before /:id)
const staff = auth(Role.HOSPITAL);
router.get("/me", staff, c.mine);
router.patch("/me", staff, validateRequest(v.myProfileSchema), c.updateMine);
router.patch("/me/capacity", staff, validateRequest(v.capacitySchema), c.capacity);
router.patch("/me/diversion", staff, validateRequest(v.diversionSchema), c.diversion);
router.get("/me/incoming", staff, c.incoming);
router.get("/me/arrivals", staff, validateRequest(v.arrivalsSchema), c.arrivals);
router.patch("/arrivals/:dispatchId/confirm", staff, validateRequest(v.confirmArrivalSchema), c.confirm);

// Admin CRUD
router.post("/", auth(Role.ADMIN), validateRequest(v.createHospitalSchema), c.create);
router.get("/", auth(Role.ADMIN), validateRequest(v.listHospitalsSchema), c.list);
router.get("/:id", auth(Role.ADMIN), validateRequest(v.hospitalIdSchema), c.get);
router.patch("/:id", auth(Role.ADMIN), validateRequest(v.updateHospitalSchema), c.update);
router.delete("/:id", auth(Role.ADMIN), validateRequest(v.hospitalIdSchema), c.remove);

export const hospitalRoutes = router;
