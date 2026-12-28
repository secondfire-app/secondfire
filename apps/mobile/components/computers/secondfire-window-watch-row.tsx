import { useLingui } from "@lingui/react/macro";
import type { UserDeviceSummary } from "@secondfire/contracts";
import { useRouter } from "expo-router";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";

const WATCHABLE = new Set(["darwin", "win32"]);

/** Opens the watch screen, shown only while one of the person's computers can share a window. */
export function SecondfireWindowWatchRow({ devices }: { devices: readonly UserDeviceSummary[] }) {
  const { t } = useLingui();
  const router = useRouter();
  if (!devices.some((device) => device.connected && WATCHABLE.has(device.platform ?? "")))
    return null;
  return (
    <SettingsGroup>
      <SettingsRow
        title={t`Watch a shared window`}
        accessibilityRole="button"
        onPress={() => router.push("/secondfire-window-watch")}
      />
    </SettingsGroup>
  );
}
