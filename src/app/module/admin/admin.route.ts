import { Router } from "express";
import { Role } from "@prisma/client";
import { auth } from "../../middleware/checkAuth";
import { validateRequest as validate } from "../../middleware/validateRequest";
import * as c from "./admin.controller";
import * as v from "./admin.validation";

const router = Router();
router.use(auth(Role.ADMIN)); // every admin route is admin-only

router.get("/dashboard", c.dashboard);

router.get("/users", validate(v.listUsersSchema), c.listUsers);
router.post("/users", validate(v.createUserSchema), c.createUser);
router.patch("/users/:id/status", validate(v.userStatusSchema), c.setUserStatus);
router.patch("/users/:id/role", validate(v.userRoleSchema), c.setUserRole);

router.get("/emergency-types", c.listTypes);
router.post("/emergency-types", validate(v.createTypeSchema), c.createType);
router.patch("/emergency-types/:id", validate(v.updateTypeSchema), c.updateType);
router.delete("/emergency-types/:id", validate(v.typeIdSchema), c.deleteType);

router.get("/settings", c.getSettingsHandler);
router.patch("/settings", validate(v.updateSettingsSchema), c.updateSettingsHandler);

router.get("/notification-templates", c.listTemplates);
router.put("/notification-templates/:key", validate(v.upsertTemplateSchema), c.upsertTemplate);
router.delete("/notification-templates/:key", validate(v.templateKeySchema), c.resetTemplate);

router.get("/audit-logs", validate(v.auditLogsSchema), c.auditLogs);
router.get("/payments", validate(v.paymentsListSchema), c.payments);

router.get("/reports/response-times", validate(v.reportRangeSchema), c.responseTimes);
router.get("/reports/trips", validate(v.reportRangeSchema), c.trips);
router.get("/reports/ambulance-utilization", validate(v.reportRangeSchema), c.utilization);
router.get("/reports/hospital-load", validate(v.reportRangeSchema), c.hospitalLoad);
router.get("/reports/cancellations", validate(v.reportRangeSchema), c.cancellations);

export const adminRoutes = router;
