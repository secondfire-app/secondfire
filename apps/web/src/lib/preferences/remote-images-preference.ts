// SECONDFIRE: data-levels
import {
  installationRemoteImagesDefault,
  normalizeRemoteImagesPreference,
  REMOTE_IMAGES_STORAGE_KEY,
} from "@secondfire/core";
import { createStoredPreference } from "./stored-preference";

// SECONDFIRE: data-levels
const unset = installationRemoteImagesDefault(import.meta.env.VITE_DEFAULT_REMOTE_IMAGES);

export const remoteImagesPreference = createStoredPreference({
  key: REMOTE_IMAGES_STORAGE_KEY,
  parse: (raw) => normalizeRemoteImagesPreference(raw, unset) === "on", // SECONDFIRE: data-levels
  serialize: (enabled) => (enabled ? "on" : "off"),
});
