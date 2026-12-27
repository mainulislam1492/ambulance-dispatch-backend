import { PrismaClient } from "@prisma/client";
import { config } from "../config";

export const prisma = new PrismaClient({
  log: config.isProd ? ["error"] : ["warn", "error"],
});

export type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];
