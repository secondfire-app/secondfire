import { createStoredPreference } from "../preferences/stored-preference";

export const COMPOSER_MODEL_PICKER_STORAGE_KEY = "rakazo.composerModelPicker";

/** Koala shows the model and effort in the composer unless the person hides the control. */
export function normalizeComposerModelPicker(raw: string | null | undefined): boolean {
  return raw?.trim().toLowerCase() !== "off";
}

export const composerModelPickerPreference = createStoredPreference({
  key: COMPOSER_MODEL_PICKER_STORAGE_KEY,
  parse: normalizeComposerModelPicker,
  serialize: (enabled) => (enabled ? "on" : "off"),
});
