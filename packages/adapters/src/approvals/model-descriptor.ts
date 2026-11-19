import type { DecisionProvider, DecisionProviderOptions } from "@rakazo/adapter-kit";
import type { ModelCatalogEntry } from "@rakazo/contracts";
import type { KoalaModelGateway } from "../koala-model-gateway.js";

/** Provider-owned decision protocol identifiers and pricing provenance. */
export interface DecisionModelDescriptor {
  provider: string;
  id: string;
  aliases?: readonly string[];
  inputUsdPerMillion: number;
  pricingVersion: string;
  pricingUrl: string;
  catalog?: ModelCatalogEntry;
  create: (options: DecisionProviderOptions & { gateway?: KoalaModelGateway }) => DecisionProvider;
  deploymentApiKey: (env: NodeJS.ProcessEnv) => string | undefined;
  includedByDefault?: boolean;
}
