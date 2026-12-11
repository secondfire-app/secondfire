import * as z from "zod";
import type { ArkbrainClient } from "./arkbrain-client.js";
import { ArkbrainRequestError, arkbrainKey } from "./arkbrain-client.js";
import type { ModelLocation } from "./organization-memory.js";

export const arkbrainGroup = z.object({ id: z.uuid(), scope_id: z.uuid(), space_id: z.uuid() });
export const arkbrainPerson = z.object({ id: z.uuid(), scope_id: z.uuid() }).merge(arkbrainKey);
export const arkbrainAgent = z.object({ id: z.uuid() }).merge(arkbrainKey);
export const arkbrainUpdated = z.object({});
const arkbrainDeleted = z.object({ deleted: z.literal(true) });

export async function deleteDirectoryRecord(client: ArkbrainClient, path: string) {
  try {
    await client("DELETE", path, arkbrainDeleted);
  } catch (error) {
    if (
      !(error instanceof ArkbrainRequestError) ||
      error.status !== 404 ||
      (error.code !== "not_found" && error.code !== undefined)
    )
      throw error;
  }
}

export function agentGrants(
  location: ModelLocation,
  blocked: boolean,
  groupScope: string,
  personScope?: string,
) {
  return {
    model_location: location,
    max_sensitivity: blocked && location !== "local" ? 0 : location === "external" ? 2 : null,
    read_scope_ids: personScope ? [personScope, groupScope] : [groupScope],
    propose_scope_ids: personScope ? [groupScope] : [],
    write_scope_ids: [personScope ?? groupScope],
  };
}
