import type {
  AgentModelOAuthCredential,
  AgentRunRequest,
  ModelCredentialFailedState,
  SecretStore,
} from "@rakazo/adapter-kit";
import { ORGANIZATION_MODEL_CONNECTION_PREFIX } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { readKoalaCompanyModels, runAsSystem } from "@rakazo/db";
import {
  oauthAccountChange,
  oauthCredentialAccountId,
  terminalOAuthRefreshErrorMarker,
} from "../runtime/pi/models/pi-oauth.js";
import { keptModelSettings, parseModelSecret, serializeModelSecret } from "./model-secret.js";
import { ModelConnectionGoneError } from "./model-selection.js";

type Refresh = NonNullable<NonNullable<AgentRunRequest["model"]["oauth"]>["refresh"]>;
type Material = { secretId: string; ciphertext: string };
const reconnect = () => new ModelConnectionGoneError("L’azienda deve ricollegare l’abbonamento.");
const revoked = () => new ModelConnectionGoneError("Collegamento aziendale revocato.");

/** Refresh and retirement serialize on the same row for the named model and its current audience. */
export function companyOAuthCallbacks(
  deps: { prisma: PrismaClient; secretStore: Pick<SecretStore, "load" | "put"> },
  scope: { spaceId: string; userId: string },
  connectionId: string,
  modelId: string,
  original: AgentModelOAuthCredential,
  stillAuthorized: () => Promise<boolean>,
  practiceId?: string,
) {
  const id = connectionId.slice(ORGANIZATION_MODEL_CONNECTION_PREFIX.length);
  async function change(held: ModelCredentialFailedState, refresh?: Parameters<Refresh>[1]) {
    if (!(await stillAuthorized())) throw revoked();
    const update = () =>
      deps.prisma.$transaction(
        async (tx) => {
          const [current] = practiceId
            ? await tx.$queryRaw<
                Material[]
              >`SELECT * FROM koala_lock_practice_model(${scope.spaceId},${practiceId},${id})`
            : await tx.$queryRaw<
                Material[]
              >`SELECT c."secretId",c.ciphertext FROM organization_model_connections c WHERE c.id=${id}
            AND EXISTS (SELECT 1 FROM koala_company_models m WHERE m."connectionId"=c.id AND m."modelId"=${modelId}) FOR UPDATE OF c`;
          if (!current || !(await stillAuthorized())) throw revoked();
          const opened = parseModelSecret(
            await deps.secretStore.load(current.ciphertext, current.secretId),
          );
          if (opened.kind !== "oauth" || opened.reconnectRequired) throw reconnect();
          const credential = opened.credential;
          if (oauthAccountChange(original, credential)) throw revoked();
          if (
            credential.access !== held.access ||
            credential.refresh !== held.refresh ||
            credential.expires !== held.expires
          )
            return { credential, retired: false };
          const signal = AbortSignal.timeout(25_000);
          let next: AgentModelOAuthCredential | undefined;
          if (refresh) {
            try {
              next = await refresh(credential, signal);
              if (!next) return { credential, retired: false };
              if (oauthAccountChange(credential, next)) next = undefined;
            } catch (error) {
              if (!terminalOAuthRefreshErrorMarker(error)) throw error;
            }
          }
          const replacement = next
            ? { ...opened, credential: next }
            : {
                kind: "oauth" as const,
                reconnectRequired: true as const,
                previousAccountId: oauthCredentialAccountId(credential),
                ...keptModelSettings(opened),
              };
          if (!(await stillAuthorized())) throw revoked();
          const stored = await deps.secretStore.put(
            serializeModelSecret(replacement),
            {
              ...scope,
              operationId: "company-model-refresh",
              traceId: "company-model-refresh",
              signal,
            },
            { ephemeral: true },
          );
          if (!(await stillAuthorized())) throw revoked();
          if (practiceId) {
            const [rotated] = await tx.$queryRaw<
              { ok: boolean }[]
            >`SELECT koala_rotate_practice_model(${scope.spaceId},${practiceId},${id},${current.secretId},${stored.id},${stored.ciphertext}) AS ok`;
            if (!rotated?.ok) throw revoked();
          } else {
            await tx.organizationModelConnection.update({
              where: {
                id,
                secretId: current.secretId,
                ciphertext: current.ciphertext,
                grantedModels: { some: { modelId } },
              },
              data: { ciphertext: stored.ciphertext, secretId: stored.id },
            });
          }
          return { credential: next, retired: !next };
        },
        { timeout: 30_000 },
      );
    return practiceId
      ? runAsSystem("renew the model designated for the authorized practice", update)
      : readKoalaCompanyModels(
          scope,
          "renew the granted subscription under the connection lock",
          update,
        );
  }
  const refreshOAuth: Refresh = async (held, refresh) => {
    const result = await change(held, refresh);
    if (!result.credential) throw reconnect();
    return result.credential;
  };
  return {
    refreshOAuth,
    retireOAuth: async (_reason: unknown, _detail?: string, failed?: ModelCredentialFailedState) =>
      (await change(failed ?? original)).retired,
  };
}
