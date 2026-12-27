import { EmergencyStatus } from "@prisma/client";
import { ApiError } from "./ApiError";

/** Single source of truth for emergency status transitions (spec section 6.3). */
export const ALLOWED_TRANSITIONS: Readonly<Record<EmergencyStatus, readonly EmergencyStatus[]>> = {
  REQUESTED: ["ASSIGNED", "QUEUED", "CANCELLED"],
  QUEUED: ["ASSIGNED", "CANCELLED"],
  // ASSIGNED -> REQUESTED: driver rejects / timeout (re-match)
  ASSIGNED: ["EN_ROUTE", "REQUESTED", "CANCELLED"],
  // EN_ROUTE -> REQUESTED: dispatcher reassigns because the driver became unavailable
  EN_ROUTE: ["ARRIVED", "REQUESTED", "CANCELLED"],
  ARRIVED: ["PICKED_UP"],
  PICKED_UP: ["AT_HOSPITAL"],
  AT_HOSPITAL: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
};

export const canTransition = (from: EmergencyStatus, to: EmergencyStatus): boolean => ALLOWED_TRANSITIONS[from].includes(to);

export const assertTransition = (from: EmergencyStatus, to: EmergencyStatus): void => {
  if (!canTransition(from, to)) {
    throw new ApiError(409, `Illegal status transition: ${from} -> ${to}`, [], "ILLEGAL_TRANSITION");
  }
};

export const ACTIVE_STATUSES: readonly EmergencyStatus[] = [
  "REQUESTED", "QUEUED", "ASSIGNED", "EN_ROUTE", "ARRIVED", "PICKED_UP", "AT_HOSPITAL",
];
export const CANCELLABLE_STATUSES: readonly EmergencyStatus[] = ["REQUESTED", "QUEUED", "ASSIGNED", "EN_ROUTE"];
