import { MenuView } from "@expo/ui/community/menu";
import { useLingui } from "@lingui/react/macro";
import type { ComputerDefaultScope, ComputerMode } from "@secondfire/contracts";
import { writeSaved } from "@secondfire/core/query";
import {
  computerDefaultOptions,
  computerModeSwitchNotice,
} from "@secondfire/i18n/secondfire-computer-defaults";
import { Alert } from "react-native";
import { selectedSpaceId } from "../../lib/api/api";
import { errorText } from "../../lib/api/user-error";
import { queryClient, rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { settingsTarget } from "../../lib/query/settings-target";
import { SettingsGroup, SettingsRow } from "../settings/settings-group";

export function useConfirmComputerModeSwitch(
  current: ComputerMode | undefined,
  onChange: (mode: ComputerMode) => void,
) {
  const { t } = useLingui();
  return (mode: ComputerMode) => {
    if (!current || mode === current) return;
    Alert.alert(t`Switch computer`, computerModeSwitchNotice(), [
      { text: t`Cancel`, style: "cancel" },
      { text: t`Continue`, onPress: () => onChange(mode) },
    ]);
  };
}

export function SecondfireComputerDefaults({
  scope,
  spaceId = selectedSpaceId() ?? undefined,
}: {
  scope: ComputerDefaultScope;
  spaceId?: string;
}) {
  const { t } = useLingui();
  const read = rpcQuery("computerDefaults/get", { scope }, spaceId);
  const { data } = useScreenQuery(read);
  const change = useSave({
    target: settingsTarget(spaceId),
    save: async (mode: ComputerMode | null, send) => {
      const saved = await send("computerDefaults/set", { scope, mode });
      await writeSaved(queryClient, read.queryKey, () => saved);
    },
    onFailed: (error) => Alert.alert(errorText(error, t`Could not save that preference`)),
  });
  if (!data) return null;
  const selected = (change.pending ? change.input : data.mode) ?? "inherit";
  const options = computerDefaultOptions(scope, data);
  return (
    <SettingsGroup label={scope === "organization" ? t`Organization` : undefined}>
      <MenuView
        actions={options.map(({ value, label }) => ({
          id: value,
          title: label,
          state: value === selected ? "on" : "off",
          attributes: { disabled: change.pending },
        }))}
        onPressAction={({ nativeEvent }) => {
          const option = options.find(({ value }) => value === nativeEvent.event);
          if (!option) return;
          const mode = option.value === "inherit" ? null : option.value;
          if (mode !== data.mode) change.run(mode);
        }}
      >
        <SettingsRow
          title={t`Computer for new bots`}
          value={options.find(({ value }) => value === selected)?.label}
          chevron="down"
          disabled={change.pending}
        />
      </MenuView>
    </SettingsGroup>
  );
}
