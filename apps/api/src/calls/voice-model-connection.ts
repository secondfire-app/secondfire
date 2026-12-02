import {
  companyVoiceChoices,
  listVoiceCatalog,
  parseModelConnectionVoiceSecret,
} from "@rakazo/adapters";
import type { Actor, VoiceCatalogEntry } from "@rakazo/contracts";
import type { VoiceDeps } from "./voice.js";

/** Only local speech and individually granted company models can be selected in this office. */
export async function accountVoiceCatalog(
  deps: VoiceDeps,
  actor: Pick<Actor, "userId" | "spaceId">,
): Promise<VoiceCatalogEntry[]> {
  const choices = await companyVoiceChoices(deps.prisma, actor);
  return listVoiceCatalog({ allowPrivateEndpoint: deps.env?.mcpAllowPrivateEndpoint }).flatMap(
    (entry) => {
      if (entry.id === "macos") return [entry];
      const modelConnections = choices
        .filter((c) => c.provider === entry.id)
        .map(({ id, label }) => ({ id, label }));
      return modelConnections.length
        ? [
            {
              ...entry,
              speechModels: false,
              speechModel: false,
              keyless: false,
              modelConnection: true,
              modelConnections,
            },
          ]
        : [];
    },
  );
}

/** Historical personal references do not reveal a connection identifier. */
export async function voiceCredentialLink(
  _deps: VoiceDeps,
  _actor: Pick<Actor, "userId">,
  row: { provider: string; secretId: string; koalaVoiceModel?: string | null },
) {
  return {
    hasKey: false,
    ...(row.koalaVoiceModel ? { modelCredentialId: row.koalaVoiceModel } : {}),
  };
}

export function voiceLinkOf(plaintext: string): { hasKey: boolean; modelCredentialId?: string } {
  const link = parseModelConnectionVoiceSecret(plaintext);
  return link ? { hasKey: false, modelCredentialId: link.credentialId } : { hasKey: true };
}
