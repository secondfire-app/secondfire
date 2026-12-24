import { i18n } from "@lingui/core";
import { ph, t } from "@lingui/core/macro";
import type { PilotReceiver, PilotStop, SecondfirePilot } from "@rakazo/contracts";
import { nameList } from "../meeting.js";

/** What happened, then what to know or do about it. */
export type PilotMessage = { title: string; body?: string };

/** The feature's own name, the same in every language. */
export function pilotLabel() {
  return t({ message: "Pilot", context: "computer automation" });
}

function receiverNames(receivers: PilotReceiver[]) {
  const names = receivers.map(({ name, nameId }) =>
    nameId ? /* lingui-extract-ignore */ i18n._({ id: nameId, message: name }) : name,
  );
  return nameList(names, i18n.locale || "en");
}

/** Shown as Pilot is turned on: who receives the images, whoever stands in for them included. */
export function pilotNotice(receivers: PilotReceiver[]) {
  const names = receiverNames(receivers.filter(({ backup }) => !backup));
  const backups = receiverNames(receivers.filter(({ backup }) => backup));
  if (!names)
    return t`Pilot sends images of the bot's screen to the provider of its model. If you use a subscription, its rules apply.`;
  return backups
    ? t`Pilot sends images of the bot's screen to ${ph({ names })} and, as backup, to ${ph({ backups })}. If you use a subscription, its rules apply.`
    : t`Pilot sends images of the bot's screen to ${ph({ names })}. If you use a subscription, its rules apply.`;
}

/** While Pilot is on and its models would reach someone nobody accepted. */
export function pilotUntoldText(
  name: string,
  receivers: PilotReceiver[],
  manager: boolean,
): Required<PilotMessage> | null {
  const names = receiverNames(receivers.filter(({ told }) => !told));
  if (!names) return null;
  return {
    title: t`New provider for ${ph({ name })}`,
    body: manager
      ? t`Pilot could send images of its screen to ${ph({ names })}. Nothing goes there until you allow it.`
      : t`Pilot could send images of its screen to ${ph({ names })}. Nothing goes there until whoever manages the bot allows it.`,
  };
}

/** What the switch does now, or what it still needs. */
export function pilotDetail(pilot: SecondfirePilot, dedicated: boolean) {
  if (pilot.working) return t`Working now. Turning it off stops the work.`;
  if (pilot.ownComputer || pilot.on)
    return t`Clicks, types and scrolls on this bot's own computer.`;
  return dedicated ? t`Not available on this type of computer.` : t`Turn on “Own computer” first.`;
}

export function pilotStopText({ state }: Pick<PilotStop, "state">): Required<PilotMessage> {
  return state === "unconfirmed"
    ? { title: t`Stop not confirmed yet`, body: t`Check the computer before going on.` }
    : { title: t`Pilot stopped`, body: t`Its computer is off.` };
}

/** Said apart from how Stop ended: it stays until the person closes it. */
export function pilotStartedText(): Required<PilotMessage> {
  return { title: t`One action had already started`, body: t`Check its result.` };
}

export function pilotUnconfirmedText(name: string): Required<PilotMessage> {
  return {
    title: t`The computer of ${ph({ name })} did not confirm the Stop`,
    body: t`Restart it to make sure Pilot has stopped. Open programs close without saving.`,
  };
}

export function computerRestartedText(status: { temporaryFilesLost?: true }): PilotMessage {
  return status.temporaryFilesLost
    ? {
        title: t`A new computer started`,
        body: t`The previous one no longer exists, so its temporary files are gone. The personal folder is still there.`,
      }
    : { title: t`Computer restarted.` };
}
