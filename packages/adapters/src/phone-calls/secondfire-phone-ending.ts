import { abortableDelay, withAbort } from "@secondfire/core";
import type { HeldLease } from "@secondfire/db";
import { LeaseLostError } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { hangUpProviderCall } from "./phone-call-recovery.js";
import type { PhoneCallService } from "./phone-call-service.js";
import { phoneLanguage } from "./secondfire-phone-language.js";
import { PHONE_APOLOGY } from "./secondfire-phone-opening.prompt.js";
import type { PhoneEnding, Reader } from "./secondfire-phone-texts.js";
import { endingText } from "./secondfire-phone-texts.js";

/** The apology, with time for the network to begin it. */
const APOLOGY_MS = 9_000;
/** How long each step may take before the next one is taken without it. */
const [READ_MS, RECORD_MS, SAY_MS, CLOSE_MS] = [2_000, 5_000, 5_000, 6_000];

/** The voice prepared for an answered call cannot open. */
export class PhoneOpeningError extends Error {}

export type EndingLine = {
  call: { id: string; userId: string; language: string | null };
  externalId: string;
  lease: HeldLease;
  service: Pick<PhoneCallService, "telephony" | "requestHangup" | "completeHangup" | "finish">;
  /** Stops the media and closes the voice. */
  leave: () => unknown;
};

/**
 * Closes a call whose voice failed or whose other side is gone. The end is recorded first, so no
 * recovery dials, redirects or makes another agent. Neither that nor anything read on the way is
 * needed to close: whatever fails, the line is hung up and the card closes on our own hangup.
 */
export async function endPhoneCall(
  why: PhoneEnding,
  read: () => Promise<Reader>,
  { call, externalId, lease, service, leave }: EndingLine,
) {
  const within = <T>(label: string, ms: number, work: () => PromiseLike<T> | T) =>
    bestEffort(label, withAbort(Promise.resolve().then(work), AbortSignal.timeout(ms)));
  const reader = await within("read who is told why a call ends", READ_MS, read);
  const language = phoneLanguage(call.language, reader?.locale) ?? "it";
  const outcome = endingText(reader ?? { locale: language }, why);
  const empty = why === "silence" || why === "hold";
  const reason = empty ? "completed" : "failed";
  const record = async () => {
    try {
      return (await service.requestHangup(call.id, { lease, reason, outcome })) ? "ours" : "other";
    } catch (error) {
      // Another process has the call now, and closes it if it has to.
      if (error instanceof LeaseLostError) return "other";
      throw error;
    }
  };
  const recorded = await within("record why a phone call ends", RECORD_MS, record);
  const close = () => within("close the voice of a phone call", CLOSE_MS, leave);
  if (recorded === "other") return void (await close());
  // Someone may be listening to a voice that broke. The network itself can still speak.
  const say = empty ? undefined : service.telephony.say?.bind(service.telephony);
  const told =
    say &&
    (await within("say why a phone call ends", SAY_MS, async () => {
      await say(
        externalId,
        { text: PHONE_APOLOGY[language], language },
        AbortSignal.timeout(SAY_MS),
      );
      return true;
    }));
  await close();
  if (told) await bestEffort("let a goodbye play", abortableDelay(APOLOGY_MS, lease.signal));
  if (!recorded) {
    await bestEffort("hang up a phone call", hangUpProviderCall(service.telephony, externalId));
    // A successful finish leaves nothing for the usual way below.
    await bestEffort("end a phone call", service.finish(call.id, { reason, outcome }));
  }
  await bestEffort("hang up a phone call", service.completeHangup(call.id, externalId, reason));
}
