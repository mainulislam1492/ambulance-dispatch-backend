import { Response } from "express";

interface ResponsePayload<T> {
  statusCode?: number;
  message: string;
  data?: T;
  meta?: Record<string, unknown>;
}

/** The "View" of the MVC layout: one standard JSON envelope for every success response. */
export const sendResponse = <T>(res: Response, { statusCode = 200, message, data, meta }: ResponsePayload<T>) => {
  res.status(statusCode).json({ success: true, message, data: data ?? null, ...(meta ? { meta } : {}) });
};
