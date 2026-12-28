import { useLingui } from "@lingui/react/macro";
import type { Bot, PilotReceiver } from "@secondfire/contracts";
import { errorCode } from "@secondfire/core";
import {
  pilotDetail,
  pilotLabel,
  pilotNotice,
  pilotStartedText,
  pilotStopText,
  pilotUnconfirmedText,
  pilotUntoldText,
} from "@secondfire/i18n/secondfire-pilot";
import { useEffect } from "react";
import { Alert } from "react-native";
import { useSpaceChanges } from "../../lib/api/roster-signals";
import { errorText } from "../../lib/api/user-error";
import { botReadsIn } from "../../lib/bots/bot-setting";
import type { pendingModel } from "../../lib/bots/secondfire-pending-model";
import { COMPUTER_LIFECYCLE_TIMEOUT_MS } from "../../lib/computers/computer";
import { usePilotAllow, usePilotRestart } from "../../lib/computers/secondfire-pilot-chat";
import { rpcQuery, useSave } from "../../lib/query/query";
import { useScreenQuery } from "../../lib/query/screen-query";
import { SettingsGroup, SettingsRow, SettingsSwitch } from "./settings-group";

/** Pilot's switch in a bot's settings, for whoever manages the bot where Pilot is offered. */
export function SecondfirePilotSetting({
  bot,
  model,
}: {
  bot: Bot;
  /** The model picked on this screen and not saved yet. */
  model: ReturnType<typeof pendingModel>;
}) {
  const { t } = useLingui();
  const read = rpcQuery("pilot/get", { botId: bot.id });
  const { data: pilot, refetch } = useScreenQuery(read);
  useSpaceChanges("runs", refetch, true);
  // The computer Pilot needs and the model it uses are chosen on the same screen.
  useEffect(() => {
    void refetch();
  }, [bot.updatedAt, refetch]);
  const onFailed = (error: Error) => Alert.alert(t`Could not change Pilot`, errorText(error));
  // The notice names who the stored models reach, so a pending choice is stored first.
  const ask = useSave({
    save: async (_, send) => {
      if (model) {
        const updated = await send("bots/update", { botId: bot.id, ...model });
        botReadsIn(bot.id).patch({ ...model, ...updated });
      }
      return send("pilot/get", { botId: bot.id });
    },
    onSaved: ({ receivers }) =>
      Alert.alert(t`Turn on Pilot?`, pilotNotice(receivers), [
        { text: t`Cancel`, style: "cancel" },
        { text: t`Turn on`, onPress: () => change.run(receivers) },
      ]),
    onFailed,
  });
  const change = useSave({
    save: (receivers: PilotReceiver[] | null, send) =>
      send(
        "pilot/set",
        {
          botId: bot.id,
          on: receivers !== null,
          ...(receivers && { receivers: receivers.map(({ key }) => key) }),
        },
        { timeoutMs: COMPUTER_LIFECYCLE_TIMEOUT_MS },
      ),
    stale: [read.queryKey],
    onSaved: ({ stop }) => {
      if (!stop || stop.state === "nothing") return;
      const { title, body } = pilotStopText(stop);
      const started = pilotStartedText();
      Alert.alert(title, stop.commandStarted ? `${body} ${started.title}. ${started.body}` : body);
    },
    onFailed: (error) => {
      // Someone else would receive the images now: the notice again, with their name.
      if (errorCode(error) === "secondfire_pilot_receivers") ask.run();
      else onFailed(error);
    },
  });
  const restart = usePilotRestart(Alert.alert);
  const allow = usePilotAllow(Alert.alert);
  if (!pilot || !(pilot.admitted || pilot.on || pilot.unconfirmedComputerId)) return null;
  const { unconfirmedComputerId: computerId } = pilot;
  const unconfirmed = computerId ? pilotUnconfirmedText(bot.name) : null;
  const untold = pilot.on ? pilotUntoldText(bot.name, pilot.receivers, true) : null;
  const footer = [unconfirmed, untold].flatMap((text) =>
    text ? [`${text.title}. ${text.body}`] : [],
  );
  return (
    <SettingsGroup footer={footer.join("\n\n") || undefined}>
      <SettingsSwitch
        label={pilotLabel()}
        detail={pilotDetail(pilot, bot.computerMode === "dedicated")}
        value={pilot.on}
        disabled={
          ask.pending || change.pending || (!pilot.on && !(pilot.admitted && pilot.ownComputer))
        }
        onChange={(on) => (on ? ask.run() : change.run(null))}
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
      {untold ? (
        <SettingsRow
          title={t`Allow`}
          tinted
          disabled={allow.pending}
          dimmed={allow.pending}
          onPress={() => allow.run({ botId: bot.id, receivers: pilot.receivers })}
        />
      ) : null}
    </SettingsGroup>
  );
}
