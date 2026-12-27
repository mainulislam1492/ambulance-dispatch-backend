import { NextFunction, Request, Response } from "express";
import { ZodType } from "zod";
import { catchAsync } from "../utils/catchAsync";

/**
 * Runs a Zod schema shaped { body?, query?, params? } and replaces the raw input with the parsed
 * output, so unknown fields are stripped and values are coerced/sanitised before controllers see them.
 */
export const validateRequest = (schema: ZodType<{ body?: unknown; query?: unknown; params?: unknown }>) =>
  catchAsync(async (req: Request, _res: Response, next: NextFunction) => {
    const parsed = await schema.parseAsync({ body: req.body ?? {}, query: req.query, params: req.params });
    if (parsed.body !== undefined) req.body = parsed.body;
    if (parsed.query !== undefined) req.query = parsed.query as Request["query"];
    if (parsed.params !== undefined) req.params = parsed.params as Request["params"];
    next();
  });
