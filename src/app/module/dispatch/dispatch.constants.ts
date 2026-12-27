import { AmbulanceType, DispatchStatus, Prisma } from "@prisma/client";

export const LIVE_DISPATCH: DispatchStatus[] = ["PENDING", "ACCEPTED", "ACTIVE"];

/** Short transactions: only DB work inside, no network calls (spec section 12). */
export const TX_OPTIONS = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeout: 5000,
  maxWait: 3000,
} as const;

/**
 * Which ambulance types may serve an emergency type's requirement.
 * ALS crews can also serve BLS needs; NEONATAL units are only for neonatal needs.
 * No requirement => a general BLS or ALS ambulance.
 */
export const compatibleAmbulanceTypes = (required: AmbulanceType | null): AmbulanceType[] => {
  switch (required) {
    case "ALS": return ["ALS"];
    case "BLS": return ["BLS", "ALS"];
    case "NEONATAL": return ["NEONATAL"];
    default: return ["BLS", "ALS"];
  }
};

/** Inverse mapping used when an ambulance becomes free: which requirements may it take? ('ANY' = no requirement) */
export const servableRequirements = (type: AmbulanceType): string[] => {
  switch (type) {
    case "ALS": return ["ALS", "BLS", "ANY"];
    case "BLS": return ["BLS", "ANY"];
    case "NEONATAL": return ["NEONATAL"];
  }
};
