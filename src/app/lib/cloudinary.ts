import { v2 as cloudinary } from "cloudinary";
import { Readable } from "node:stream";
import { config } from "../config";
import { ApiError } from "../utils/ApiError";
import { logger } from "../utils/logger";

const { cloudName, apiKey, apiSecret } = config.cloudinary;
const configured = Boolean(cloudName && apiKey && apiSecret);
if (configured) cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

export interface UploadedAsset {
  secureUrl: string;
  publicId: string;
}

export const uploadBuffer = (buffer: Buffer, folder: string): Promise<UploadedAsset> => {
  if (!configured) throw new ApiError(503, "File storage is not configured");
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `ambulance-system/${folder}`, resource_type: "image", overwrite: false },
      (err, result) => {
        if (err || !result) return reject(err ?? new Error("Upload failed"));
        resolve({ secureUrl: result.secure_url, publicId: result.public_id });
      },
    );
    Readable.from(buffer).pipe(stream);
  });
};

/** Best-effort cleanup of a replaced / deleted asset. Never throws. */
export const destroyAsset = async (publicId?: string | null): Promise<void> => {
  if (!publicId || !configured) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
  } catch (err) {
    logger.warn("Cloudinary destroy failed", err);
  }
};
