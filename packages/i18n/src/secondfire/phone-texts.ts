import { t } from "@lingui/core/macro";

/** Shown once a voice account was disconnected or got another key, while it may hold our agents. */
export function leftPhoneAgentsText(changed: { leftAgents?: string[] } | undefined): string | null {
  if (!changed?.leftAgents?.length) return null;
  const names = changed.leftAgents.join(", ");
  return t`The previous account may still hold these temporary agents of phone calls. If you find them, delete them: ${names}`;
}
