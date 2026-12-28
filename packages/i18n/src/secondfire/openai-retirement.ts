import { t } from "@lingui/core/macro";

export function modelRetirementNotice(entries: readonly { retiringModels?: string[] }[]) {
  const names = entries.find((entry) => entry.retiringModels?.length)?.retiringModels;
  if (!names) return undefined;
  return [
    names.join(", "),
    t`Unavailable from January 14, 2027. Choose replacements here and in affected bots and routines.`,
  ].join(". ");
}

export function speechRetirementNotice() {
  return t`OpenAI read-aloud ends January 6, 2027. Choose another provider in Voice settings or a device voice where available.`;
}

export function speechRetirementError(message: unknown) {
  if (
    message === "OpenAI no longer reads messages aloud. Choose another provider in Voice settings."
  )
    return t`OpenAI no longer reads messages aloud. Choose another provider in Voice settings.`;
  if (message === "Choose another provider in Voice settings to read messages aloud.")
    return t`Choose another provider in Voice settings to read messages aloud.`;
  return undefined;
}

export function isSpeechRetirementError(message: string) {
  return (
    Boolean(speechRetirementError(message)) ||
    message ===
      t`OpenAI no longer reads messages aloud. Choose another provider in Voice settings.` ||
    message === t`Choose another provider in Voice settings to read messages aloud.`
  );
}
