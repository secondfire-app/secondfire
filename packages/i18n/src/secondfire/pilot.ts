import { ph, t } from "@lingui/core/macro";
import type {
  Me,
  ModelCatalogEntry,
  ModelCredential,
  PilotStop,
  SecondfirePilot,
} from "@rakazo/contracts";
import { modelConnectionNames } from "@rakazo/contracts";
import { botModelKey, botModelState, errorCode, parseModelOptionKey } from "@rakazo/core";

/** Who receives the bot's screen: the provider of the model the bot runs on. */
export function pilotProviderName({
  bot,
  locked,
  me,
  catalog,
  credentials,
}: {
  bot: Parameters<typeof botModelKey>[0];
  /** The model the Space runs every bot on. */
  locked?: { provider: string } | null;
  me: Pick<Me, "defaultProvider" | "defaultModel" | "defaultCredentialId"> | undefined;
  catalog: readonly ModelCatalogEntry[] | undefined;
  credentials: readonly ModelCredential[] | undefined;
}): string | undefined {
  if (!me || !catalog || !credentials) return undefined;
  const { selectedModel, shownKey } = botModelState({
    credentials,
    catalog,
    me,
    modelKey: botModelKey(bot),
  });
  const provider = locked?.provider ?? selectedModel?.provider ?? me.defaultProvider;
  const entry = catalog.find((item) => item.provider === provider);
  if (!entry) return undefined;
  const connection = parseModelOptionKey(shownKey)?.credentialId;
  return modelConnectionNames(
    entry,
    locked ? undefined : credentials.find(({ id }) => id === connection),
  ).providerName;
}

/** The feature's own name, the same in every language. */
export function pilotLabel() {
  return t({ message: "Pilot", context: "computer automation" });
}

/** Shown once, as Pilot is turned on. */
export function pilotNotice(provider: string | undefined) {
  return provider
    ? t`Pilot sends images of the bot's screen to ${ph({ provider })}. If you use a subscription, its rules apply.`
    : t`Pilot sends images of the bot's screen to the provider of its model. If you use a subscription, its rules apply.`;
}

/** What the switch does now, or what it still needs. */
export function pilotDetail(pilot: SecondfirePilot, dedicated: boolean) {
  if (pilot.working) return t`Working now. Turning it off stops the work.`;
  if (pilot.ownComputer || pilot.on)
    return t`Clicks, types and scrolls on this bot's own computer.`;
  return dedicated ? t`Not available on this type of computer.` : t`Turn on “Own computer” first.`;
}

export function pilotStopText({ state, commandStarted }: PilotStop) {
  if (state === "unconfirmed")
    return t`Stop sent, but not confirmed yet. Check the computer before going on.`;
  return commandStarted
    ? t`Pilot stopped. One action had already started: check its result.`
    : t`Pilot stopped. Its computer is off.`;
}

export function pilotUnconfirmedText(name: string) {
  return t`The computer of ${ph({ name })} did not confirm the Stop. Restart it to make sure Pilot has stopped. Open programs close without saving.`;
}

export function computerRestartedText(status: { temporaryFilesLost?: true }) {
  return status.temporaryFilesLost
    ? t`A new computer started. The previous one no longer exists, so its temporary files are gone. The personal folder is still there.`
    : t`Computer restarted.`;
}

export function pilotErrorText(error: unknown): string | undefined {
  switch (errorCode(error)) {
    case "secondfire_pilot_not_admitted":
      return t`This installation does not offer Pilot. Whoever manages it can turn it on.`;
    case "secondfire_pilot_private_required":
      return t`Turn on “Own computer” first.`;
    case "secondfire_pilot_stop_unconfirmed":
      return t`The computer still does not confirm the Stop. Try again in a moment.`;
  }
}
