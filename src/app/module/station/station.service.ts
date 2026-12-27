import { prisma } from "../../lib/prisma";
import { ApiError } from "../../utils/ApiError";
import { auditAsync } from "../../utils/audit";
import { CACHE_KEYS, cached, invalidateCache } from "../../utils/cache";

const select = { id: true, name: true, latitude: true, longitude: true, zone: true } as const;

export const listStations = () =>
  cached(CACHE_KEYS.stations, 3600, () => prisma.station.findMany({ orderBy: { name: "asc" }, select }));

export const getStation = async (id: string) => {
  const s = await prisma.station.findUnique({ where: { id }, select });
  if (!s) throw new ApiError(404, "Station not found");
  return s;
};

export const createStation = async (data: { name: string; latitude: number; longitude: number; zone: string }, actorId: string) => {
  const s = await prisma.station.create({ data, select });
  await invalidateCache(CACHE_KEYS.stations);
  auditAsync({ actorId, action: "STATION_CREATE", entity: "Station", entityId: s.id });
  return s;
};

export const updateStation = async (id: string, data: Partial<{ name: string; latitude: number; longitude: number; zone: string }>, actorId: string) => {
  const s = await prisma.station.update({ where: { id }, data, select }); // P2025 -> 404
  await invalidateCache(CACHE_KEYS.stations);
  auditAsync({ actorId, action: "STATION_UPDATE", entity: "Station", entityId: id, metadata: data });
  return s;
};

export const deleteStation = async (id: string, actorId: string) => {
  await prisma.station.delete({ where: { id } }); // P2003 (ambulances still attached) -> 409
  await invalidateCache(CACHE_KEYS.stations);
  auditAsync({ actorId, action: "STATION_DELETE", entity: "Station", entityId: id });
};
