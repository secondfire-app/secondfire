import { useLingui } from "@lingui/react/macro";
import type { Bot } from "@rakazo/contracts";
import { memberLimits } from "@rakazo/contracts";
import {
  pilotDetail,
  pilotLabel,
  pilotNotice,
  pilotProviderName,
  pilotStopText,
  pilotUnconfirmedText,
} from "@rakazo/i18n/secondfire-pilot";
import { useEffect } from "react";
import { Alert } from "react-native";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { errorText } from "../../lib/api/user-error";
import { COMPUTER_LIFECYCLE_TIMEOUT_MS } from "../../lib/computers/computer";
import { usePilotRestart } from "../../lib/computers/secondfire-pilot-chat";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./settings-group";

/** Pilot's switch in a bot's settings, for whoever manages the bot where Pilot is offered. */
export function SecondfirePilotSetting({ bot }: { bot: Bot }) {
  const { t } = useLingui();
  const read = rpcQuery("pilot/get", { botId: bot.id });
  const { data: pilot, refetch } = useScreenQuery(read);
  useSpaceChanges("runs", refetch, true);
  // The computer Pilot needs is chosen on the same screen.
  useEffect(() => {
    void refetch();
  }, [bot.updatedAt, refetch]);
  const provider = pilotProviderName({
    bot,
    locked: memberLimits(useScreenQuery(rpcQuery("spacePolicy/get")).data).model,
    me: useScreenQuery(rpcQuery("me")).data,
    catalog: useScreenQuery(rpcQuery("models/list")).data,
    credentials: useScreenQuery(rpcQuery("models/credentials")).data,
  });
  const change = useSave({
    save: (on: boolean, send) =>
      send("pilot/set", { botId: bot.id, on }, { timeoutMs: COMPUTER_LIFECYCLE_TIMEOUT_MS }),
    stale: [read.queryKey],
    onSaved: ({ stop }) => {
      if (stop) Alert.alert(pilotStopText(stop));
    },
    onFailed: (error) => Alert.alert(t`Could not change Pilot`, errorText(error)),
  });
  const restart = usePilotRestart(Alert.alert);
  if (!pilot || !(pilot.admitted || pilot.on || pilot.unconfirmedComputerId)) return null;
  const { unconfirmedComputerId: computerId } = pilot;
  return (
    <SettingsGroup footer={computerId ? pilotUnconfirmedText(bot.name) : undefined}>
      <SettingsSwitch
        label={pilotLabel()}
        detail={pilotDetail(pilot, bot.computerMode === "dedicated")}
        value={pilot.on}
        disabled={change.pending || (!pilot.on && !(pilot.admitted && pilot.ownComputer))}
        onChange={(on) => {
          if (!on) return change.run(false);
          Alert.alert(t`Turn on Pilot?`, pilotNotice(provider), [
            { text: t`Cancel`, style: "cancel" },
            { text: t`Turn on`, onPress: () => change.run(true) },
          ]);
        }}
      />
      {computerId ? (
        <SettingsRow
          title={restart.pending ? t`Restarting…` : t`Restart computer`}
          tinted
          disabled={restart.pending}
          dimmed={restart.pending}
          onPress={() => restart.run({ botId: bot.id, computerId })}
        />
      ) : null}
    </SettingsGroup>
  );
}
