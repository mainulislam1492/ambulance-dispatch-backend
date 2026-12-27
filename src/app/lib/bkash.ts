import { config } from "../config";
import { redis } from "./redis";
import { ApiError } from "../utils/ApiError";
import { logger } from "../utils/logger";

const TOKEN_KEY = "bkash:token";
const { baseUrl, appKey, appSecret, username, password } = config.bkash;

const assertConfigured = () => {
  if (!baseUrl || !appKey || !appSecret || !username || !password) throw new ApiError(503, "Payment gateway is not configured");
};

const post = async <T>(path: string, body: unknown, headers: Record<string, string>): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000), // never hang a request on a slow gateway
    });
  } catch (err) {
    logger.error(`bKash ${path} unreachable`, err);
    throw new ApiError(502, "Payment gateway is unreachable");
  }
  if (!res.ok) {
    logger.error(`bKash ${path} returned HTTP ${res.status}`);
    throw new ApiError(502, "Payment gateway error");
  }
  return (await res.json()) as T;
};

let tokenInFlight: Promise<string> | null = null;

/** Grant token, cached in Redis until shortly before it expires. Concurrent callers share one grant call. */
const getToken = async (): Promise<string> => {
  assertConfigured();
  try {
    const cachedToken = await redis.get(TOKEN_KEY);
    if (cachedToken) return cachedToken;
  } catch (err) {
    logger.warn("bKash token cache read failed", err);
  }
  if (tokenInFlight) return tokenInFlight;
  tokenInFlight = (async () => {
    const r = await post<{ statusCode?: string; id_token?: string; expires_in?: number }>(
      "/tokenized/checkout/token/grant",
      { app_key: appKey, app_secret: appSecret },
      { username: username!, password: password! },
    );
    if (r.statusCode !== "0000" || !r.id_token) throw new ApiError(502, "Could not authenticate with the payment gateway");
    const ttl = Math.max(60, (r.expires_in ?? 3600) - 120);
    redis.set(TOKEN_KEY, r.id_token, "EX", ttl).catch((e) => logger.warn("bKash token cache write failed", e));
    return r.id_token;
  })().finally(() => { tokenInFlight = null; });
  return tokenInFlight;
};

const authed = async () => ({ Authorization: await getToken(), "X-APP-Key": appKey! });

export interface BkashCreateResponse { statusCode?: string; statusMessage?: string; paymentID?: string; bkashURL?: string }
export interface BkashPaymentResult {
  statusCode?: string; statusMessage?: string; paymentID?: string; trxID?: string;
  transactionStatus?: string; amount?: string; merchantInvoiceNumber?: string;
}

export const bkash = {
  createPayment: async (p: { amount: number; invoice: string; payerReference: string; callbackURL: string }) =>
    post<BkashCreateResponse>(
      "/tokenized/checkout/create",
      { mode: "0011", payerReference: p.payerReference, callbackURL: p.callbackURL, amount: p.amount.toFixed(2), currency: "BDT", intent: "sale", merchantInvoiceNumber: p.invoice },
      await authed(),
    ),
  executePayment: async (paymentID: string) => post<BkashPaymentResult>("/tokenized/checkout/execute", { paymentID }, await authed()),
  queryPayment: async (paymentID: string) => post<BkashPaymentResult>("/tokenized/checkout/payment/status", { paymentID }, await authed()),
};
