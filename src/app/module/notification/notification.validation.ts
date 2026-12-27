import { z } from "zod";
import { paginationQuery } from "../../utils/pagination";

export const listNotificationsSchema = z.object({
  query: z.object({ ...paginationQuery, unread: z.enum(["true", "false"]).default("false") }),
});
export const markReadSchema = z.object({ params: z.object({ id: z.string().uuid() }) });
