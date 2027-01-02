import { t } from "@lingui/core/macro";
import type { ImageModelRetirement } from "@secondfire/contracts";
import { knownOpenAIImageLabel } from "@secondfire/contracts";

function shown(id: string) {
  return knownOpenAIImageLabel(id) ?? id;
}

/** Shown before the shutdown date. The names are the ones in the picker, not the stored ids. */
export function imageModelRetirementNotice(row: ImageModelRetirement | undefined) {
  if (!row || row.retired) return undefined;
  const modelId = shown(row.modelId);
  const replacementId = shown(row.replacementId);
  return t`${modelId} is unavailable from February 10, 2027. Choose ${replacementId} to keep making images.`;
}

export function imageModelRetirementError(row: ImageModelRetirement | undefined) {
  if (!row?.retired) return undefined;
  const modelId = shown(row.modelId);
  const replacementId = shown(row.replacementId);
  const alternateId = shown(row.alternateId);
  return t`${modelId} is no longer available. Choose ${replacementId} or ${alternateId}.`;
}
