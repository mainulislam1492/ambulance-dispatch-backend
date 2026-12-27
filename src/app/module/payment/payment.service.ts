import { randomBytes } from "node:crypto";
import { PaymentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { bkash, BkashPaymentResult } from "../../lib/bkash";
import { config } from "../../config";
import { ApiError } from "../../utils/ApiError";
import { logger } from "../../utils/logger";

const SESSION_REUSE_MS = 10 * 60 * 1000;

export async function createBkashPayment(trackingCode: string) {
  const r = await prisma.emergencyRequest.findUnique({
    where: { trackingCode },
    select: {
      id: true, status: true, feeAmount: true,
      payments: { where: { status: { in: ["PENDING", "PAID"] } }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, bkashUrl: true, bkashPaymentId: true, amount: true, merchantInvoiceNumber: true, createdAt: true } },
    },
  });
  if (!r) throw new ApiError(404, "No request found for this tracking code");
  if (r.status !== "COMPLETED") throw new ApiError(409, "Payment is possible after the trip is completed");
  if (!r.feeAmount || r.feeAmount <= 0) throw new ApiError(409, "No fee is due for this trip");
  if (r.payments.some((p) => p.status === "PAID")) throw new ApiError(409, "This trip has already been paid");

  // Re-use a recent, still-open checkout session instead of opening a second one.
  const open = r.payments.find((p) => p.status === "PENDING" && p.bkashUrl && Date.now() - p.createdAt.getTime() < SESSION_REUSE_MS);
  if (open) return { paymentId: open.bkashPaymentId, bkashURL: open.bkashUrl, amount: open.amount, merchantInvoiceNumber: open.merchantInvoiceNumber };

  if (!config.bkash.callbackUrl) throw new ApiError(503, "Payment gateway is not configured");
  const invoice = `INV-${trackingCode}-${randomBytes(4).toString("hex")}`.toUpperCase();

  // Network call happens outside any DB transaction.
  const created = await bkash.createPayment({ amount: r.feeAmount, invoice, payerReference: trackingCode, callbackURL: config.bkash.callbackUrl });
  if (created.statusCode !== "0000" || !created.paymentID || !created.bkashURL) {
    logger.error("bKash create failed", { code: created.statusCode, message: created.statusMessage });
    throw new ApiError(502, "Could not start the payment. Please try again.");
  }

  await prisma.$transaction([
    prisma.payment.updateMany({ where: { requestId: r.id, status: "PENDING" }, data: { status: "CANCELLED", failureReason: "Superseded by a new checkout session" } }),
    prisma.payment.create({
      data: { requestId: r.id, amount: r.feeAmount, merchantInvoiceNumber: invoice, bkashPaymentId: created.paymentID, bkashUrl: created.bkashURL },
    }),
  ]);
  return { paymentId: created.paymentID, bkashURL: created.bkashURL, amount: r.feeAmount, merchantInvoiceNumber: invoice };
}

const isCompleted = (res: BkashPaymentResult) => res.statusCode === "0000" && res.transactionStatus === "Completed";

/** Settles one PENDING payment against the gateway. Returns the final status. Safe to call repeatedly / concurrently. */
async function settle(payment: { id: string; amount: number; bkashPaymentId: string; merchantInvoiceNumber: string }): Promise<PaymentStatus> {
  const lock = await redis.set(`lock:bkash:${payment.bkashPaymentId}`, "1", "EX", 30, "NX");
  if (!lock) return "PENDING"; // another worker/request is already settling it

  try {
    let result = await bkash.executePayment(payment.bkashPaymentId);
    if (!isCompleted(result)) {
      // e.g. "already completed" after a duplicate callback, or a timeout: ask the gateway for the truth.
      result = await bkash.queryPayment(payment.bkashPaymentId);
    }

    const verified =
      isCompleted(result) &&
      !!result.trxID &&
      Math.round(Number(result.amount)) === payment.amount && // never trust the redirect: amount and invoice must match ours
      result.merchantInvoiceNumber === payment.merchantInvoiceNumber;

    const next: PaymentStatus = verified ? "PAID" : "FAILED";
    // Conditional update: a payment that is no longer PENDING is never processed twice.
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: verified ? { status: "PAID", trxId: result.trxID } : { status: "FAILED", failureReason: (result.statusMessage ?? "Payment not completed").slice(0, 200) },
    });
    return next;
  } finally {
    redis.del(`lock:bkash:${payment.bkashPaymentId}`).catch(() => undefined);
  }
}

export async function handleBkashCallback(paymentID: string, status: "success" | "failure" | "cancel") {
  const payment = await prisma.payment.findUnique({
    where: { bkashPaymentId: paymentID },
    select: { id: true, status: true, amount: true, bkashPaymentId: true, merchantInvoiceNumber: true, request: { select: { trackingCode: true } } },
  });
  if (!payment) throw new ApiError(404, "Payment not found");
  const base = { trackingCode: payment.request.trackingCode, trxId: null as string | null };
  if (payment.status !== "PENDING") return { ...base, status: payment.status }; // idempotent

  if (status !== "success") {
    await prisma.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: { status: status === "cancel" ? "CANCELLED" : "FAILED", failureReason: `Gateway reported: ${status}` },
    });
  } else {
    await settle({ ...payment, bkashPaymentId: payment.bkashPaymentId! });
  }
  const final = await prisma.payment.findUniqueOrThrow({ where: { id: payment.id }, select: { status: true, trxId: true } });
  return { ...base, status: final.status, trxId: final.trxId };
}

/** Safety net for interrupted callbacks (spec: query payment). Called by the background job. */
export async function reconcilePendingPayments(limit = 10) {
  const rows = await prisma.payment.findMany({
    where: { status: "PENDING", bkashPaymentId: { not: null }, createdAt: { lt: new Date(Date.now() - 5 * 60_000), gt: new Date(Date.now() - 24 * 3600_000) } },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, amount: true, bkashPaymentId: true, merchantInvoiceNumber: true },
  });
  for (const p of rows) {
    try {
      const q = await bkash.queryPayment(p.bkashPaymentId!);
      if (isCompleted(q)) await settle({ ...p, bkashPaymentId: p.bkashPaymentId! });
    } catch (err) {
      logger.warn(`payment reconcile failed for ${p.id}`, err);
    }
  }
}

export async function getPaymentsForRequest(requestId: string, user: { userId: string; role: string }) {
  const r = await prisma.emergencyRequest.findFirst({
    where: { id: requestId, ...(user.role === "ADMIN" ? {} : { callerUserId: user.userId }) },
    select: {
      trackingCode: true, feeAmount: true,
      payments: { orderBy: { createdAt: "desc" }, select: { id: true, amount: true, currency: true, method: true, status: true, trxId: true, merchantInvoiceNumber: true, createdAt: true } },
    },
  });
  if (!r) throw new ApiError(404, "Request not found");
  return { trackingCode: r.trackingCode, feeAmount: r.feeAmount, payments: r.payments };
}
