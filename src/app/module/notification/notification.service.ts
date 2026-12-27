import { NotificationChannel, Role } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { CACHE_KEYS, cached } from "../../utils/cache";
import { logger } from "../../utils/logger";
import { ApiError } from "../../utils/ApiError";
import { buildMeta, paginate } from "../../utils/pagination";

type Template = { title: string; body: string };

export const DEFAULT_TEMPLATES = {
  REQUEST_RECEIVED: { title: "Request received", body: "Your emergency request {{trackingCode}} has been received. Keep this code to track it." },
  AMBULANCE_ASSIGNED_CALLER: { title: "Ambulance assigned", body: "Ambulance {{plate}} has been assigned to request {{trackingCode}}." },
  DISPATCH_NEW_DRIVER: { title: "New dispatch", body: "New {{priority}} priority emergency ({{trackingCode}}), {{distanceKm}} km away. Please accept or reject." },
  DISPATCH_REJECTED: { title: "Driver rejected dispatch", body: "Ambulance {{plate}} rejected request {{trackingCode}}: {{reason}}. The request is being re-matched." },
  DISPATCH_TIMEOUT: { title: "Dispatch timed out", body: "Ambulance {{plate}} did not respond to request {{trackingCode}} in time. The request is being re-matched." },
  DISPATCH_RELEASED_DRIVER: { title: "Dispatch released", body: "Dispatch for request {{trackingCode}} was released by the control room." },
  REQUEST_CANCELLED_DRIVER: { title: "Request cancelled", body: "Request {{trackingCode}} was cancelled. You are available again." },
  HOSPITAL_INCOMING: { title: "Patient incoming", body: "Incoming {{priority}} patient ({{emergencyType}}), request {{trackingCode}}, ambulance {{plate}}." },
  TRIP_COMPLETED: { title: "Trip completed", body: "Your trip {{trackingCode}} is complete. Fee: {{amount}} BDT. You can now pay using your tracking code." },
} as const satisfies Record<string, Template>;

export type TemplateKey = keyof typeof DEFAULT_TEMPLATES;
type Vars = Record<string, string | number | null | undefined>;

const loadOverrides = () =>
  cached<Record<string, Template>>(CACHE_KEYS.templates, 300, async () => {
    const rows = await prisma.notificationTemplate.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, { title: r.title, body: r.body }]));
  });

const render = (text: string, vars: Vars) => text.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(vars[k] ?? ""));

export interface NotifyItem {
  userId?: string | null;
  requestId?: string | null;
  template: TemplateKey;
  vars?: Vars;
  channel?: NotificationChannel;
}

/**
 * Inserts notifications in one batched INSERT. Called AFTER the main transaction commits and
 * never throws: a notification failure must not undo or fail the operation that triggered it.
 */
export const notify = async (items: NotifyItem[]): Promise<void> => {
  const list = items.filter(Boolean);
  if (!list.length) return;
  try {
    const overrides = await loadOverrides();
    await prisma.notification.createMany({
      data: list.map((i) => {
        const tpl = overrides[i.template] ?? DEFAULT_TEMPLATES[i.template];
        const vars = i.vars ?? {};
        return {
          userId: i.userId ?? null,
          requestId: i.requestId ?? null,
          channel: i.channel ?? "IN_APP",
          title: render(tpl.title, vars),
          message: render(tpl.body, vars),
        };
      }),
    });
  } catch (err) {
    logger.error("notification insert failed", err);
  }
};

/** One query for the recipients + one batched insert, however many dispatchers exist. */
export const notifyRole = async (role: Role, item: Omit<NotifyItem, "userId">): Promise<void> => {
  try {
    const users = await prisma.user.findMany({ where: { role, status: "ACTIVE" }, select: { id: true } });
    await notify(users.map((u) => ({ ...item, userId: u.id })));
  } catch (err) {
    logger.error("role notification failed", err);
  }
};

// ---- API-facing queries ----

export const listMine = async (userId: string, page: number, limit: number, unreadOnly: boolean) => {
  const where = { userId, ...(unreadOnly ? { isRead: false } : {}) };
  const [items, total, unread] = await prisma.$transaction([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      ...paginate(page, limit),
      select: { id: true, requestId: true, channel: true, title: true, message: true, isRead: true, createdAt: true },
    }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, isRead: false } }),
  ]);
  return { items, meta: { ...buildMeta(page, limit, total), unread } };
};

export const markRead = async (userId: string, id: string) => {
  // Ownership is part of the WHERE clause, so one user can never touch another's notifications.
  const res = await prisma.notification.updateMany({ where: { id, userId }, data: { isRead: true } });
  if (res.count === 0) throw new ApiError(404, "Notification not found");
};

export const markAllRead = async (userId: string) => {
  const res = await prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
  return res.count;
};
