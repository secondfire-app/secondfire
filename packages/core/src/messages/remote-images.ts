export const REMOTE_IMAGES_STORAGE_KEY = "rakazo.loadRemoteImages";
export type RemoteImagesPreference = "on" | "off";

export function normalizeRemoteImagesPreference(
  raw: string | null | undefined,
  unset: RemoteImagesPreference = "on", // SECONDFIRE: data-levels
): RemoteImagesPreference {
  if (raw == null) return unset; // SECONDFIRE: data-levels
  return raw.trim().toLowerCase() === "on" ? "on" : "off";
}

// SECONDFIRE: data-levels
/** An installation's choice for readers who made none: only "off" makes images wait for a tap. */
export function installationRemoteImagesDefault(raw: string | undefined): RemoteImagesPreference {
  return raw?.trim().toLowerCase() === "off" ? "off" : "on";
}
