import { ClientError, readBoundedJsonResponse } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { recordAuditEvent } from "@rakazo/db";
import * as z from "zod";
import type { PilotActor } from "../data-levels.js";
import { pilotModelLevelBlocked } from "../data-levels.js";
import { pilotEnabled } from "../runtime.js";
import { loopbackEndpoint } from "./config.js";

function pilotTranscriptionUrl() {
  const configured = process.env.KOALA_DEFAULT_TRANSCRIPTION_URL?.trim();
  return pilotEnabled() && configured ? loopbackEndpoint(configured) : undefined;
}

export function pilotDictationStatus() {
  return pilotEnabled() ? Boolean(pilotTranscriptionUrl()) : undefined;
}

export async function pilotTranscribe(
  prisma: PrismaClient,
  actor: PilotActor,
  input: { audio: Uint8Array; mimeType: string; language?: string; signal?: AbortSignal },
  maxBytes: number,
) {
  if (!pilotEnabled()) return;
  const endpoint = pilotTranscriptionUrl();
  if (!endpoint) throw new ClientError("SERVICE_UNAVAILABLE", "La dettatura non è disponibile.");
  if (input.audio.byteLength === 0 || input.audio.byteLength > maxBytes)
    throw new ClientError("BAD_REQUEST", "La registrazione è vuota o troppo grande.");
  if (await pilotModelLevelBlocked(prisma, actor.spaceId, "privato"))
    throw new ClientError("FORBIDDEN", "Il livello dei dati blocca la dettatura.");
  const signal = AbortSignal.any([
    AbortSignal.timeout(60_000),
    ...(input.signal ? [input.signal] : []),
  ]);
  const form = new FormData();
  form.set("file", new Blob([new Uint8Array(input.audio)], { type: input.mimeType }), "dictation");
  form.set("model", "transcription");
  if (input.language) form.set("language", input.language);
  const result = await fetch(endpoint, { method: "POST", body: form, signal, redirect: "error" })
    .then(async (response) => {
      if (!response.ok) {
        await response.body?.cancel();
        return;
      }
      return z
        .object({ text: z.string() })
        .parse(await readBoundedJsonResponse(response, 64_000, signal));
    })
    .catch(() => undefined);
  await recordAuditEvent({
    action: "koala.model_call",
    actor: { type: "user", id: actor.userId },
    spaceId: actor.spaceId,
    target: { type: "model", id: "transcription" },
    metadata: { provider: "local", purpose: "dettatura", payer: "installation", level: "privato" },
    outcome: result ? "success" : "denied",
  });
  input.signal?.throwIfAborted();
  if (!result)
    throw new ClientError(
      "SERVICE_UNAVAILABLE",
      "La dettatura non è disponibile.",
      "KOALA_TRANSCRIPTION_UNAVAILABLE",
    );
  return result;
}
