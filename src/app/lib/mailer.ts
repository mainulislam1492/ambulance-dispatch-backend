import nodemailer from "nodemailer";
import { config } from "../config";
import { logger } from "../utils/logger";

const { host, port, user, pass, from } = config.smtp;
const transporter =
  host && port
    ? nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: user && pass ? { user, pass } : undefined,
        pool: true,
      })
    : null;

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/**
 * Fire-and-forget email. Failures are logged and never affect the caller (spec section 16).
 * Without SMTP settings (development only) the message is written to the log instead.
 */
export const sendMail = (to: string, subject: string, html: string, devPreview?: string): void => {
  if (!transporter) {
    if (!config.isProd) logger.info(`[mail:dev] to=${to} subject="${subject}" ${devPreview ?? ""}`);
    return;
  }
  transporter
    .sendMail({ from: from ?? user, to, subject, html })
    .catch((err) => logger.error(`Email to ${to} failed`, err));
};
