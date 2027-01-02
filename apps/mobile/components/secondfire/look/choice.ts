import { createDevicePreference } from "../../../lib/preferences/device-preference";

export function readChoices(raw: string | null): readonly string[] {
  if (!raw) return [];
  try {
    const saved: unknown = JSON.parse(raw);
    return Array.isArray(saved) && saved.every((value) => typeof value === "string") ? saved : [];
  } catch {
    return [];
  }
}

export function changeChoice(keys: readonly string[], account: string, enabled: boolean) {
  if (!account || keys.includes(account) === enabled) return keys;
  return enabled ? [...keys, account] : keys.filter((key) => key !== account);
}

export const phoneChoices = createDevicePreference<readonly string[]>({
  key: "secondfire.look.ios",
  parse: readChoices,
  serialize: (keys) => (keys.length ? JSON.stringify(keys) : null),
});
