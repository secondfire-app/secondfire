import type { ArtifactStore } from "@secondfire/adapter-kit";
import { readSecondfireEnv } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { recordAuditEvent } from "@secondfire/db";
import * as z from "zod";
import type { DataLevel, PilotActor } from "./data-levels.js";
import { PilotPermissionError, visibleArtifact } from "./data-levels.js";

export const deliveryChoices = z.enum(["once", "target", "kind"]);
type Choice = z.infer<typeof deliveryChoices>;
type Delivery = {
  id: string;
  artifact_id: string;
  destination: string;
  level: DataLevel;
  status: "pending" | "sending" | "sent" | "uncertain";
};

export const pilotDeliveryMaxBytes = 1024 * 1024;

function deliveryUrl(destination: string) {
  const local = URL.parse(destination);
  if (
    local?.protocol === "http:" &&
    local.hostname === "127.0.0.1" &&
    local.port &&
    !local.username &&
    !local.password &&
    !local.search &&
    !local.hash &&
    local.href === destination
  )
    return local;
}

export function configuredPilotDeliveries() {
  return (readSecondfireEnv("PILOT_DELIVERY_URLS") ?? "")
    .split(",")
    .map((entry) => deliveryUrl(entry.trim()))
    .filter((entry) => entry !== undefined);
}

function permittedDestination(destination: string) {
  const url = configuredPilotDeliveries().find((entry) => entry.href === destination);
  if (!url) throw new PilotPermissionError("FORBIDDEN", "La destinazione non è approvata.");
  return url;
}

function checkRelease(artifact: { level: DataLevel; size: number }) {
  if (artifact.level === "riservato")
    throw new PilotPermissionError("FORBIDDEN", "Un documento riservato resta nell’azienda.");
  if (artifact.size > pilotDeliveryMaxBytes)
    throw new PilotPermissionError("FORBIDDEN", "Il documento supera il limite di invio.");
}

function choices(level: DataLevel) {
  return level === "pubblico" ? deliveryChoices.options : (["once"] as const);
}

export async function requestDelivery(
  prisma: PrismaClient,
  store: ArtifactStore,
  actor: PilotActor,
  input: { requestId: string; artifactId: string; destination: string },
  signal: AbortSignal,
) {
  const { requestId, artifactId, destination } = input;
  const url = permittedDestination(destination);
  const artifact = await visibleArtifact(prisma, artifactId);
  checkRelease(artifact);
  await prisma.$executeRaw`
    INSERT INTO secondfire_document_deliveries (id, space_id, user_id, artifact_id, destination, level, status)
    VALUES (${requestId}::uuid, ${actor.spaceId}, ${actor.userId}, ${artifactId}, ${url.href},
      ${artifact.level}::secondfire_data_level, 'pending')
    ON CONFLICT (id) DO NOTHING
  `;
  const [delivery] = await prisma.$queryRaw<Delivery[]>`
    SELECT id, artifact_id, destination, level::text, status
    FROM secondfire_document_deliveries WHERE id = ${requestId}::uuid
  `;
  if (
    !delivery ||
    delivery.artifact_id !== artifactId ||
    delivery.destination !== url.href ||
    delivery.level !== artifact.level
  )
    throw new PilotPermissionError("CONFLICT", "Crea una nuova richiesta di invio.");
  if (delivery.status !== "pending") return { id: delivery.id, status: delivery.status };
  const [rule] = await prisma.$queryRaw<{ allowed: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM secondfire_delivery_rules
      WHERE space_id = ${actor.spaceId} AND user_id = ${actor.userId}
        AND ((kind = 'target' AND destination = ${url.href}) OR kind = 'kind')) AS allowed
  `;
  if (artifact.level === "pubblico" && rule?.allowed)
    return approveDelivery(prisma, store, actor, delivery.id, "once", signal);
  return {
    id: delivery.id,
    status: delivery.status,
    document: artifact.name,
    destination: url.href,
    level: delivery.level,
    reason: delivery.level === "privato" ? "Invio di un documento privato." : null,
    choices: choices(delivery.level),
  };
}

export async function approveDelivery(
  prisma: PrismaClient,
  store: ArtifactStore,
  actor: PilotActor,
  id: string,
  decision: Choice,
  signal: AbortSignal,
) {
  const delivery = await prisma.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Delivery[]>`
      SELECT id, artifact_id, destination, level::text, status
      FROM secondfire_document_deliveries WHERE id = ${id}::uuid FOR UPDATE
    `;
    if (!row) throw new PilotPermissionError("NOT_FOUND", "Richiesta di invio non trovata.");
    if (row.status !== "pending")
      throw new PilotPermissionError("CONFLICT", "Questa richiesta è già stata elaborata.");
    const url = permittedDestination(row.destination);
    const artifact = await visibleArtifact(tx, row.artifact_id);
    checkRelease(artifact);
    if (artifact.level !== row.level)
      throw new PilotPermissionError("CONFLICT", "Il livello è cambiato. Richiedi un nuovo invio.");
    if (decision !== "once" && artifact.level !== "pubblico")
      throw new PilotPermissionError("FORBIDDEN", "Questo invio ammette una sola autorizzazione.");
    if (decision !== "once") {
      const match = decision === "target" ? url.href : "";
      await tx.$executeRaw`
        INSERT INTO secondfire_delivery_rules VALUES (${actor.spaceId}, ${actor.userId}, ${decision}, ${match})
        ON CONFLICT DO NOTHING
      `;
    }
    await tx.$executeRaw`
      UPDATE secondfire_document_deliveries SET status = 'sending' WHERE id = ${id}::uuid
    `;
    return row;
  });

  // An HTTP outcome can be ambiguous. A second click never sends the same delivery again.
  let sent = false;
  try {
    const url = permittedDestination(delivery.destination);
    const artifact = await visibleArtifact(prisma, delivery.artifact_id);
    checkRelease(artifact);
    if (artifact.level !== delivery.level)
      throw new PilotPermissionError("CONFLICT", "Il livello è cambiato. Richiedi un nuovo invio.");
    const context = { ...actor, operationId: id, traceId: id, signal };
    if (!store.getBounded) throw new Error("Delivery requires bounded artifact reads");
    const bytes = await store.getBounded(artifact.storageKey, context, pilotDeliveryMaxBytes);
    if (bytes.length > pilotDeliveryMaxBytes) throw new Error("Delivery exceeds byte limit");
    const current = await visibleArtifact(prisma, delivery.artifact_id);
    if (current.level !== delivery.level || current.hash !== artifact.hash)
      throw new PilotPermissionError(
        "CONFLICT",
        "Il documento è cambiato. Richiedi un nuovo invio.",
      );
    const result = await fetch(url, {
      method: "POST",
      body: new Uint8Array(bytes),
      headers: { "content-type": "application/octet-stream", "idempotency-key": id },
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    sent = result.ok;
    await result.body?.cancel();
  } finally {
    const status = sent ? "sent" : "uncertain";
    await prisma.$executeRaw`
      UPDATE secondfire_document_deliveries SET status = ${status} WHERE id = ${id}::uuid
    `;
    await recordAuditEvent({
      action: "secondfire.document_delivery",
      actor: { type: "user", id: actor.userId },
      spaceId: actor.spaceId,
      target: { type: "artifact", id: delivery.artifact_id },
      metadata: { level: delivery.level, decision, status },
      outcome: sent ? "success" : "failure",
    });
  }
  return { id, status: sent ? "sent" : "uncertain" };
}
