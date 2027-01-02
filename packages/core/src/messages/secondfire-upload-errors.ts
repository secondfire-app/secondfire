/** Stable codes for attachment uploads. The apps translate them; the person never sees the code. */
export const ATTACHMENT_UPLOAD_RATE_LIMITED = "ATTACHMENT_UPLOAD_RATE_LIMITED";
export const ATTACHMENT_UPLOAD_INVALID = "ATTACHMENT_UPLOAD_INVALID";
export const ATTACHMENT_UPLOAD_OPEN_QUOTA = "ATTACHMENT_UPLOAD_OPEN_QUOTA";
export const ATTACHMENT_UPLOAD_TOO_LARGE = "ATTACHMENT_UPLOAD_TOO_LARGE";
export function attachmentUploadTooLarge(maxBytes: number): string {
  return `${ATTACHMENT_UPLOAD_TOO_LARGE}:${maxBytes}`;
}
export const ATTACHMENT_UPLOAD_TOO_MANY_PARTS = "ATTACHMENT_UPLOAD_TOO_MANY_PARTS";
export const ATTACHMENT_UPLOAD_PART_INVALID = "ATTACHMENT_UPLOAD_PART_INVALID";
export const ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE = "ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE";
export const ATTACHMENT_UPLOAD_CHUNK_EMPTY = "ATTACHMENT_UPLOAD_CHUNK_EMPTY";
export const ATTACHMENT_UPLOAD_SESSION_INVALID = "ATTACHMENT_UPLOAD_SESSION_INVALID";
export const ATTACHMENT_UPLOAD_COMPLETION_INVALID = "ATTACHMENT_UPLOAD_COMPLETION_INVALID";
export const ATTACHMENT_UPLOAD_RECEIPT_INVALID = "ATTACHMENT_UPLOAD_RECEIPT_INVALID";
export const ATTACHMENT_UPLOAD_SIZE_MISMATCH = "ATTACHMENT_UPLOAD_SIZE_MISMATCH";

/** Stable codes for an on-device speech download. They name no engine and no file. */
export const SPEECH_MODEL_UNVERIFIED = "SPEECH_MODEL_UNVERIFIED";
export const SPEECH_MODEL_INTEGRITY = "SPEECH_MODEL_INTEGRITY";
export const SPEECH_MODEL_UNPACK = "SPEECH_MODEL_UNPACK";
export const SPEECH_MODEL_UNPACK_TOO_LARGE = "SPEECH_MODEL_UNPACK_TOO_LARGE";
export const SPEECH_MODEL_DOWNLOAD_TOO_LARGE = "SPEECH_MODEL_DOWNLOAD_TOO_LARGE";
export const SPEECH_MODEL_UNKNOWN = "SPEECH_MODEL_UNKNOWN";
export const SPEECH_MODEL_DOWNLOAD = "SPEECH_MODEL_DOWNLOAD";
export const SPEECH_MODEL_UNAVAILABLE = "SPEECH_MODEL_UNAVAILABLE";

const SPEECH_MODEL_CODES = new Set([
  SPEECH_MODEL_UNVERIFIED,
  SPEECH_MODEL_INTEGRITY,
  SPEECH_MODEL_UNPACK,
  SPEECH_MODEL_UNPACK_TOO_LARGE,
  SPEECH_MODEL_DOWNLOAD_TOO_LARGE,
  SPEECH_MODEL_UNKNOWN,
  SPEECH_MODEL_DOWNLOAD,
  SPEECH_MODEL_UNAVAILABLE,
]);

/** A download failure the person can read, with the engine's own words left behind. */
export function speechModelFailure(error: unknown): Error {
  const message = error instanceof Error ? error.message.trim() : "";
  if (SPEECH_MODEL_CODES.has(message)) return error instanceof Error ? error : new Error(message);
  if (/integrity/i.test(message)) return new Error(SPEECH_MODEL_INTEGRITY);
  if (/size limit|exceeds/i.test(message)) return new Error(SPEECH_MODEL_UNPACK_TOO_LARGE);
  if (/decompress|gzip|unpack|compressed/i.test(message)) return new Error(SPEECH_MODEL_UNPACK);
  if (/unavailable|not linked|not loaded|could not load|could not start/i.test(message)) {
    return new Error(SPEECH_MODEL_UNAVAILABLE);
  }
  return new Error(SPEECH_MODEL_DOWNLOAD);
}
