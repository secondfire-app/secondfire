import type { ModelCatalogEntry, ModelCredential } from "@secondfire/contracts";
import type { ConnectedModelChoice } from "@secondfire/core";
import { connectedModelChoices } from "@secondfire/core";
import { localizeModelEntry } from "@secondfire/i18n/model-provider";

export { modelOptionKey, parseModelOptionKey } from "@secondfire/core";

/** The models the connected credentials can run, as one list for a picker. */
export function connectedModelOptions(
  credentials: ModelCredential[],
  catalog: ModelCatalogEntry[],
): ConnectedModelChoice[] {
  return connectedModelChoices(credentials, catalog.map(localizeModelEntry), {
    connectedOnly: true,
  });
}
