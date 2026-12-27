import { config } from "../config";

type Level = "info" | "warn" | "error";

const write = (level: Level, message: string, meta?: unknown) => {
  if (config.isTest) return;
  const entry = { level, time: new Date().toISOString(), message, ...(meta !== undefined ? { meta: serialise(meta) } : {}) };
  const line = config.isProd ? JSON.stringify(entry) : `[${entry.time}] ${level.toUpperCase()} ${message}${meta !== undefined ? " " + JSON.stringify(entry.meta) : ""}`;
  (level === "error" ? console.error : level === "warn" ? console.warn : console.log)(line);
};

const serialise = (meta: unknown) =>
  meta instanceof Error ? { name: meta.name, message: meta.message, stack: config.isProd ? undefined : meta.stack } : meta;

export const logger = {
  info: (m: string, meta?: unknown) => write("info", m, meta),
  warn: (m: string, meta?: unknown) => write("warn", m, meta),
  error: (m: string, meta?: unknown) => write("error", m, meta),
};
