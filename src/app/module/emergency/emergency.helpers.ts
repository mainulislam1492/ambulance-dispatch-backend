import { randomInt } from "node:crypto";
import { Priority } from "@prisma/client";

const SCORE: Record<Priority, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
const BY_SCORE: Record<number, Priority> = { 1: "LOW", 2: "MEDIUM", 3: "HIGH", 4: "CRITICAL" };

export const priorityScore = (p: Priority) => SCORE[p];

/** Initial priority comes from the emergency type; many patients raise it (max CRITICAL). */
export const computePriority = (base: Priority, patientCount: number) => {
  const boost = patientCount >= 10 ? 2 : patientCount >= 5 ? 1 : 0;
  const score = Math.min(4, SCORE[base] + boost);
  return { priority: BY_SCORE[score], priorityScore: score };
};

// No 0/O/1/I/L: codes are read out over the phone.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const TRACKING_CODE_REGEX = /^AMB-[A-HJKMNP-Z2-9]{10}$/;

/** ~49 bits from a CSPRNG: the code is the only credential guarding a guest's request. */
export const generateTrackingCode = (): string => {
  let out = "";
  for (let i = 0; i < 10; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return `AMB-${out}`;
};

/** +8801XXXXXXXXX and 01XXXXXXXXX are the same number. */
export const normalisePhone = (p: string): string => (p.startsWith("+88") ? p.slice(3) : p);

export const PUBLIC_STATUS_LABEL = {
  REQUESTED: "Received",
  QUEUED: "Received (waiting for an ambulance)",
  ASSIGNED: "Assigned",
  EN_ROUTE: "En route",
  ARRIVED: "Ambulance arrived",
  PICKED_UP: "Picked up",
  AT_HOSPITAL: "At hospital",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
} as const;
