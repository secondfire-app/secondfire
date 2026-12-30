import { abortableDelay } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { heldLeases, LeaseHeldError, runAsSystem, withLease } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";
import { phoneAgentVoices } from "./secondfire-phone-model.js";

const OFFER = "phone-agent-voices:api";
const OFFER_MS = 60_000;
/** Soon enough that a server taking over from another leaves almost no gap. */
const RETRY_MS = 3_000;

/**
 * Says for as long as this server runs that it can carry calls with a phone agent. A worker may
 * place a call only while someone says so: an older server, or one with the switch off, would
 * answer the phone and have no voice. Returns how to stop saying it.
 */
export function offerPhoneAgentVoices(prisma: PrismaClient): () => Promise<void> {
  if (!phoneAgentVoices()) return async () => {};
  const stopping = new AbortController();
  const offer = async () => {
    while (!stopping.signal.aborted) {
      const held = withLease(prisma, OFFER, { ttlMs: OFFER_MS }, async ({ signal }) => {
        await new Promise<void>((resolve) => {
          const done = AbortSignal.any([signal, stopping.signal]);
          if (done.aborted) return resolve();
          done.addEventListener("abort", () => resolve(), { once: true });
        });
      });
      // Held by another server that offers the same.
      const kept = held.catch((error: unknown) => {
        if (!(error instanceof LeaseHeldError)) throw error;
      });
      await bestEffort("offer phone voices", kept);
      await abortableDelay(RETRY_MS, stopping.signal);
    }
  };
  const running = offer();
  return async () => {
    stopping.abort();
    await running;
  };
}

export async function phoneAgentVoicesOffered(prisma: PrismaClient) {
  const held = await runAsSystem("check that a server offers phone voices", () =>
    heldLeases(prisma, [OFFER]),
  );
  return held.has(OFFER);
}
