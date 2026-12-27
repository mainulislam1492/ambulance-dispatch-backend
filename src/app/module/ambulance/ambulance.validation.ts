import { z } from "zod";
import { AmbulanceStatus, AmbulanceType } from "@prisma/client";
import { paginationQuery } from "../../utils/pagination";

const uuid = z.string().uuid();
const plate = z.string().trim().toUpperCase().min(3).max(20).regex(/^[A-Z0-9\- ]+$/, "Invalid plate number");

export const createAmbulanceSchema = z.object({
  body: z.object({
    plateNumber: plate,
    type: z.nativeEnum(AmbulanceType),
    stationId: uuid,
    status: z.enum(["AVAILABLE", "OFFLINE"]).default("OFFLINE"),
  }).strict(),
});
export const updateAmbulanceSchema = z.object({
  params: z.object({ id: uuid }),
  body: z.object({
    plateNumber: plate,
    type: z.nativeEnum(AmbulanceType),
    stationId: uuid,
    status: z.enum(["AVAILABLE", "OFFLINE"]),
  }).partial().strict(),
});
export const ambulanceIdSchema = z.object({ params: z.object({ id: uuid }) });
export const listAmbulancesSchema = z.object({
  query: z.object({
    ...paginationQuery,
    status: z.nativeEnum(AmbulanceStatus).optional(),
    type: z.nativeEnum(AmbulanceType).optional(),
    stationId: uuid.optional(),
  }),
});
export const availabilitySchema = z.object({ body: z.object({ status: z.enum(["AVAILABLE", "OFFLINE"]) }).strict() });
export const locationSchema = z.object({
  body: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).strict(),
});
