import { t } from "@lingui/core/macro";
import type { ImageModelRetirement } from "@secondfire/contracts";

/** Shown before the shutdown date. Every image model still accepting requests ends on that day. */
export function imageModelRetirementNotice(row: ImageModelRetirement | undefined) {
  if (!row || row.retired) return undefined;
  const { modelId, replacementId } = row;
  return t`${modelId} is unavailable from February 10, 2027. Confirm ${replacementId} to keep making images.`;
}

export function imageModelRetirementError(row: ImageModelRetirement | undefined) {
  if (!row?.retired) return undefined;
  const { modelId, replacementId, alternateId } = row;
  return t`${modelId} is no longer available. Choose ${replacementId} or ${alternateId}.`;
}
