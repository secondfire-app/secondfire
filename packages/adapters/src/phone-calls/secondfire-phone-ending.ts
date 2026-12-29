import { abortableDelay } from "@secondfire/core";
import type { HeldLease } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import type { PhoneCallService } from "./phone-call-service.js";
import { phoneLanguage } from "./secondfire-phone-language.js";
import { PHONE_APOLOGY } from "./secondfire-phone-opening.prompt.js";
import type { PhoneEnding, Reader } from "./secondfire-phone-texts.js";
import { endingText } from "./secondfire-phone-texts.js";

/** The apology, with time for the network to begin it. */
const APOLOGY_MS = 9_000;

/** The voice prepared for an answered call cannot open. */
export class PhoneOpeningError extends Error {}

export type EndingLine = {
  call: { id: string; userId: string; language: string | null };
  externalId: string;
  lease: HeldLease;
  service: Pick<PhoneCallService, "telephony" | "requestHangup" | "completeHangup">;
  /** Stops the media and closes the voice. */
  leave: () => unknown;
};

/**
 * Closes a call whose voice failed or whose other side is gone. The end is recorded before
 * anything else, so no recovery dials, redirects or makes another agent, and the card closes on
 * our own hangup instead of waiting for the network to confirm one.
 */
export async function endPhoneCall(why: PhoneEnding, reader: Reader, line: EndingLine) {
  const { call, externalId, lease, service, leave } = line;
  const empty = why === "silence" || why === "hold";
  const reason = empty ? "completed" : "failed";
  const requested = await service
    .requestHangup(call.id, { lease, reason, outcome: endingText(reader, why) })
    .catch(async (error: unknown) => {
      await leave();
      throw error;
    });
  if (!requested) return void (await leave());
  // Someone may be listening to a voice that broke. The network itself can still speak.
  const say = empty ? undefined : service.telephony.say?.bind(service.telephony);
  const language = phoneLanguage(call.language, reader?.locale) ?? "it";
  const told =
    say &&
    (await bestEffort(
      "say why a phone call ends",
      say(externalId, { text: PHONE_APOLOGY[language], language }, AbortSignal.timeout(5_000)).then(
        () => true,
      ),
    ));
  await leave();
  if (told) await abortableDelay(APOLOGY_MS, lease.signal);
  await service.completeHangup(call.id, externalId, reason);
}
