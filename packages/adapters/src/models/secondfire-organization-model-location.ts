import { ClientError } from "@secondfire/core";
import { parseModelSecret, serializeModelSecret } from "./model-secret.js";
import type { ModelLocation } from "./secondfire-model-location.js";

export function withOrganizationModelLocation(plaintext: string, modelLocation?: ModelLocation) {
  if (modelLocation === undefined) return plaintext;
  const secret = parseModelSecret(plaintext);
  if (secret.kind === "openai_compatible")
    return serializeModelSecret({ ...secret, modelLocation });
  if (modelLocation !== "external")
    throw new ClientError(
      "BAD_REQUEST",
      "Local and enclave models require an OpenAI-compatible connection.",
    );
  return plaintext;
}
