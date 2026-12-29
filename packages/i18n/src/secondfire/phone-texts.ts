import { t } from "@lingui/core/macro";

/** What the server writes about a phone call in its own words, in the reader's language. */
export function phoneCallText(text: string): string {
  switch (text) {
    case "Agent audio was interrupted":
      return t`The assistant's voice was interrupted`;
    case "Used the keypad":
      return t`The assistant pressed keys on the phone`;
    case "The call could not start because the voice connection was unavailable.":
      return t`The call could not start because the voice connection was unavailable.`;
    default:
      return text;
  }
}

/** Shown after a voice provider is disconnected while its account may still hold our agents. */
export function leftPhoneAgentsText(disconnected?: { leftAgents?: string[] }): string | null {
  if (!disconnected?.leftAgents?.length) return null;
  const names = disconnected.leftAgents.join(", ");
  return t`Disconnected. Check that account for these temporary agents and delete them: ${names}`;
}
