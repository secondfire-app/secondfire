import type { TileSettings } from "@secondfire/core/secondfire-home";
import { readTileSettings } from "@secondfire/core/secondfire-home";
import { useQuery } from "@tanstack/react-query";
import type { StoredPreference } from "../../lib/preferences/stored-preference";
import { createStoredPreference } from "../../lib/preferences/stored-preference";
import { queryClient, useQueryUserId } from "../../lib/query/query";
import { organizationsQuery, useOrganizations } from "../../lib/spaces/organizations";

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
  // Observe the existing read without starting a second one. A failed or offline lookup
  // leaves the initial layout usable without writing choices under a guessed company.
  const company = useQuery({ ...organizationsQuery(userId ?? null), enabled: false }, queryClient);
  const known = Boolean(userId && activeOrganizationId);
  return {
    settings: known ? settings : {},
    save: known ? store.set : undefined,
    waiting: !known && company.isPending && company.fetchStatus !== "paused",
  };
}
