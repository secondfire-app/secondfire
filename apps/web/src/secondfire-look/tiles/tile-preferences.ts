import type { TileSettings } from "@secondfire/core/secondfire-home";
import { readTileSettings } from "@secondfire/core/secondfire-home";
import type { StoredPreference } from "../../lib/preferences/stored-preference";
import { createStoredPreference } from "../../lib/preferences/stored-preference";
import { useQueryUserId } from "../../lib/query/query";
import { useOrganizations } from "../../lib/spaces/organizations";

const preferences = new Map<string, StoredPreference<TileSettings>>();

function preference(userId: string | null, companyId: string | null) {
  const key = `secondfire.tiles.${JSON.stringify([userId, companyId])}`;
  let store = preferences.get(key);
  if (!store) {
    store = createStoredPreference({ key, parse: readTileSettings, serialize: JSON.stringify });
    preferences.set(key, store);
  }
  return store;
}

/** One layout per person and company, shared by windows on this device. */
export function useTilePreferences() {
  const userId = useQueryUserId();
  const { activeOrganizationId } = useOrganizations();
  const store = preference(userId ?? null, activeOrganizationId);
  const settings = store.use();
  return { settings, save: userId && activeOrganizationId ? store.set : undefined };
}
