import multer from "multer";
import { NextFunction, Request, Response } from "express";
import { ApiError } from "../utils/ApiError";

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB
const IMAGE_MIME = ["image/jpeg", "image/png", "image/webp"];
const DOC_MIME = [...IMAGE_MIME, "application/pdf"];

const build = (allowed: string[]) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 5 },
    fileFilter: (_req, file, cb) =>
      allowed.includes(file.mimetype) ? cb(null, true) : cb(new ApiError(400, `Unsupported file type: ${file.mimetype}`)),
  }).single("file");

export const imageUpload = build(IMAGE_MIME);
export const documentUpload = build(DOC_MIME);

/** The client-declared MIME type is spoofable, so also check the file's magic bytes. */
const detectType = (b: Buffer): string | null => {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.subarray(0, 4).toString("ascii") === "RIFF" && b.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (b.length >= 5 && b.subarray(0, 5).toString("ascii") === "%PDF-") return "application/pdf";
  return null;
};

export const verifyUploadedFile = (req: Request, _res: Response, next: NextFunction) => {
  const file = req.file;
  if (!file) return next(new ApiError(400, "A file is required (multipart field name: file)"));
  const actual = detectType(file.buffer);
  if (!actual || actual !== file.mimetype) return next(new ApiError(400, "File content does not match its declared type"));
  next();
};
