import type { RemoteImagesPreference } from "@secondfire/core";
// SECONDFIRE: data-levels
import {
  installationRemoteImagesDefault,
  normalizeRemoteImagesPreference,
  REMOTE_IMAGES_STORAGE_KEY,
} from "@secondfire/core";
import { createDevicePreference } from "./device-preference";

export type { RemoteImagesPreference };

const preference = createDevicePreference<RemoteImagesPreference>({
  key: REMOTE_IMAGES_STORAGE_KEY,
  // Wait for SecureStore before making requests the reader may have disabled.
  initialValue: "off",
  // SECONDFIRE: data-levels
  parse: (raw) =>
    normalizeRemoteImagesPreference(
      raw,
      installationRemoteImagesDefault(process.env.EXPO_PUBLIC_DEFAULT_REMOTE_IMAGES),
    ),
  serialize: (value) => value,
});

export const loadRemoteImagesPreference = preference.load;
export const setRemoteImagesPreference = preference.set;
export const subscribeRemoteImages = preference.subscribe;

export function getCachedRemoteImagesEnabled(): boolean {
  return preference.get() === "on";
}
