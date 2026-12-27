import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import * as service from "./notification.service";

export const listMine = catchAsync(async (req, res) => {
  const { page, limit, unread } = req.query as unknown as { page: number; limit: number; unread: "true" | "false" };
  const { items, meta } = await service.listMine(req.user!.userId, page, limit, unread === "true");
  sendResponse(res, { message: "Notifications retrieved", data: items, meta });
});

export const markRead = catchAsync(async (req, res) => {
  await service.markRead(req.user!.userId, req.params.id);
  sendResponse(res, { message: "Notification marked as read" });
});

export const markAllRead = catchAsync(async (req, res) => {
  const updated = await service.markAllRead(req.user!.userId);
  sendResponse(res, { message: "All notifications marked as read", data: { updated } });
});
