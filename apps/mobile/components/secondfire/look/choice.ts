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

// A locked keychain is different from a successful read with no saved choices.
export const phoneChoices = createDevicePreference<{ keys: readonly string[]; ready: boolean }>({
  key: "secondfire.look.ios",
  initialValue: { keys: [], ready: false },
  parse: (raw) => ({ keys: readChoices(raw), ready: true }),
  serialize: ({ keys }) => (keys.length ? JSON.stringify(keys) : null),
});
