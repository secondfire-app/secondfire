import { useEffect } from "react";
import type { StoredPreference } from "../../lib/preferences/stored-preference";
import { createStoredPreference } from "../../lib/preferences/stored-preference";
import type { BarPreferences } from "./section";
import { MAX_SECTIONS } from "./section";

const remembered = new Map<string, StoredPreference<BarPreferences>>();

export function readBar(raw: string | null): BarPreferences {
  if (!raw) return {};
  try {
    const saved = JSON.parse(raw);
    return {
      stage: saved?.stage === 6 || saved?.stage === 8 ? saved.stage : 4,
      symbols: saved?.symbols === true,
      chosen: Array.isArray(saved?.chosen)
        ? saved.chosen.filter((id: unknown) => typeof id === "string").slice(0, MAX_SECTIONS)
        : undefined,
    };
  } catch {
    return {};
  }
}

/** Local to the person and the Space, including windows opened on different Spaces. */
export function barPreference(userId: string, spaceId: string) {
  const key = `secondfire.bar.${userId}.${spaceId}`;
  let preference = remembered.get(key);
  if (!preference) {
    preference = createStoredPreference({ key, parse: readBar, serialize: JSON.stringify });
    remembered.set(key, preference);
  }
  return preference;
}

/** Never shrink the automatic bar when a bot leaves. Home knows when the first bot has worked. */
export function useBarGrowth(
  userId: string | undefined,
  spaceId: string | null | undefined,
  count: number | undefined,
  started = false,
) {
  useEffect(() => {
    if (!userId || !spaceId || !count) return;
    const stage = count >= 3 ? 8 : count === 2 || started ? 6 : 4;
    const store = barPreference(userId, spaceId);
    const saved = store.get();
    if (stage > (saved.stage ?? 4)) store.set({ ...saved, stage });
  }, [userId, spaceId, count, started]);
}
