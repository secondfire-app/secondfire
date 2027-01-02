import { t } from "@lingui/core/macro";
import { attachmentSizeLabel } from "@secondfire/contracts";
import {
  ATTACHMENT_UPLOAD_CHUNK_EMPTY,
  ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE,
  ATTACHMENT_UPLOAD_COMPLETION_INVALID,
  ATTACHMENT_UPLOAD_INVALID,
  ATTACHMENT_UPLOAD_OPEN_QUOTA,
  ATTACHMENT_UPLOAD_PART_INVALID,
  ATTACHMENT_UPLOAD_RATE_LIMITED,
  ATTACHMENT_UPLOAD_RECEIPT_INVALID,
  ATTACHMENT_UPLOAD_SESSION_INVALID,
  ATTACHMENT_UPLOAD_SIZE_MISMATCH,
  ATTACHMENT_UPLOAD_TOO_LARGE,
  ATTACHMENT_UPLOAD_TOO_MANY_PARTS,
  SPEECH_MODEL_DOWNLOAD,
  SPEECH_MODEL_DOWNLOAD_TOO_LARGE,
  SPEECH_MODEL_INTEGRITY,
  SPEECH_MODEL_UNAVAILABLE,
  SPEECH_MODEL_UNKNOWN,
  SPEECH_MODEL_UNPACK,
  SPEECH_MODEL_UNPACK_TOO_LARGE,
  SPEECH_MODEL_UNVERIFIED,
} from "@secondfire/core";

/** One place for upload and speech-download codes. The wording names no engine and no file. */
export function codedErrorText(error: unknown): string | undefined {
  const message = (
    typeof error === "string"
      ? error
      : error &&
          typeof error === "object" &&
          "message" in error &&
          typeof error.message === "string"
        ? error.message
        : ""
  ).trim();
  if (message.startsWith(`${ATTACHMENT_UPLOAD_TOO_LARGE}:`)) {
    const bytes = Number(message.slice(ATTACHMENT_UPLOAD_TOO_LARGE.length + 1));
    if (Number.isSafeInteger(bytes) && bytes > 0) {
      const limit = attachmentSizeLabel(bytes);
      return t`The attachment exceeds the ${limit} limit.`;
    }
  }
  switch (message) {
    case ATTACHMENT_UPLOAD_OPEN_QUOTA:
      return t`The open uploads limit has been reached. Finish or cancel other uploads and try again.`;
    case ATTACHMENT_UPLOAD_RATE_LIMITED:
      return t`Too many attachment uploads. Wait a few minutes and try again.`;
    case ATTACHMENT_UPLOAD_INVALID:
      return t`The attachment upload is not valid.`;
    case ATTACHMENT_UPLOAD_TOO_LARGE:
      return t`The attachment exceeds the size limit.`;
    case ATTACHMENT_UPLOAD_TOO_MANY_PARTS:
      return t`The attachment needs too many parts.`;
    case ATTACHMENT_UPLOAD_PART_INVALID:
      return t`The attachment part is not valid.`;
    case ATTACHMENT_UPLOAD_CHUNK_TOO_LARGE:
      return t`The upload piece is too large.`;
    case ATTACHMENT_UPLOAD_CHUNK_EMPTY:
      return t`The upload piece is empty.`;
    case ATTACHMENT_UPLOAD_SESSION_INVALID:
      return t`The upload session is not valid or has expired.`;
    case ATTACHMENT_UPLOAD_COMPLETION_INVALID:
      return t`The attachment upload could not be finished.`;
    case ATTACHMENT_UPLOAD_RECEIPT_INVALID:
      return t`The attachment part receipt is not valid.`;
    case ATTACHMENT_UPLOAD_SIZE_MISMATCH:
      return t`The uploaded parts do not match the expected size.`;
    case SPEECH_MODEL_UNVERIFIED:
      return t`This browser cannot verify the offline speech model.`;
    case SPEECH_MODEL_INTEGRITY:
      return t`The offline speech model failed its integrity check.`;
    case SPEECH_MODEL_UNPACK:
      return t`This browser cannot unpack the offline speech model.`;
    case SPEECH_MODEL_UNPACK_TOO_LARGE:
      return t`The unpacked offline speech model exceeds the size limit.`;
    case SPEECH_MODEL_DOWNLOAD_TOO_LARGE:
      return t`The downloaded offline speech model exceeds the expected size.`;
    case SPEECH_MODEL_UNKNOWN:
      return t`The offline speech model is not available.`;
    case SPEECH_MODEL_DOWNLOAD:
      return t`Could not download the offline speech model.`;
    case SPEECH_MODEL_UNAVAILABLE:
      return t`The offline speech model is unavailable on this device.`;
    default:
      return undefined;
  }
}
