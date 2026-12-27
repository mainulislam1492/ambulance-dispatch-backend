import { z } from "zod";
const uuid = z.string().uuid();
const body = {
  name: z.string().trim().min(2).max(100),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  zone: z.string().trim().min(1).max(60),
};
export const createStationSchema = z.object({ body: z.object(body).strict() });
export const updateStationSchema = z.object({ params: z.object({ id: uuid }), body: z.object(body).partial().strict() });
export const stationIdSchema = z.object({ params: z.object({ id: uuid }) });
