import { MAX_MODEL_CONNECTION_LABEL } from "@secondfire/contracts";
import { sliceWellFormed } from "@secondfire/core";

export function renameLabel(value: string | undefined) {
  return value ? sliceWellFormed(value.trim(), MAX_MODEL_CONNECTION_LABEL) : undefined;
}
