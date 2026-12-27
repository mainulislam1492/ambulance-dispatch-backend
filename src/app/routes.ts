import { Router } from "express";
import { adminRoutes } from "./module/admin/admin.route";
import { ambulanceRoutes } from "./module/ambulance/ambulance.route";
import { authRoutes } from "./module/auth/auth.route";
import { dispatchRoutes } from "./module/dispatch/dispatch.route";
import { driverRoutes } from "./module/driver/driver.route";
import { emergencyRoutes } from "./module/emergency/emergency.route";
import { hospitalRoutes } from "./module/hospital/hospital.route";
import { notificationRoutes } from "./module/notification/notification.route";
import { paymentRoutes } from "./module/payment/payment.route";
import { stationRoutes } from "./module/station/station.route";
import { userRoutes } from "./module/user/user.route";

const router = Router();
router.use("/auth", authRoutes);
router.use("/users", userRoutes);
router.use("/emergencies", emergencyRoutes);
router.use("/dispatch", dispatchRoutes);
router.use("/ambulances", ambulanceRoutes);
router.use("/drivers", driverRoutes);
router.use("/hospitals", hospitalRoutes);
router.use("/stations", stationRoutes);
router.use("/payments", paymentRoutes);
router.use("/notifications", notificationRoutes);
router.use("/admin", adminRoutes);

export const apiRouter = router;
