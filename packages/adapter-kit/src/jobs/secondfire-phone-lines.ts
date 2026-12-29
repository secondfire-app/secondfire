import type { BackgroundJob } from "../background-jobs.js";

type BoughtNumber = { provider: string; externalId: string };

export const phoneLineReleaseJobKey = ({ provider, externalId }: BoughtNumber) =>
  `phone_line.release:${provider}:${externalId}`;

/** Gives back a number that was bought and that no one got. */
export function phoneLineReleaseJob(
  { provider, externalId }: BoughtNumber,
  availableAt: Date,
): BackgroundJob {
  return {
    name: "phone_line.release",
    payload: { provider, externalId },
    availableAt,
    replaceKey: phoneLineReleaseJobKey({ provider, externalId }),
  };
}
