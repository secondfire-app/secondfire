import type { MutableModels } from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";
import { registerDigitalOceanModelProvider } from "../../../providers/model/digitalocean/digitalocean-model-provider.js";
import { registerOpenAiChatGptModelProvider } from "../../../providers/model/openai-chatgpt/model-provider.js"; // SECONDFIRE: chatgpt-app-access

/** Pi's bundled providers plus the hosted providers Secondfire adds to them. */
export function piBuiltinModels(options?: Parameters<typeof builtinModels>[0]): MutableModels {
  return registerOpenAiChatGptModelProvider(
    // SECONDFIRE: chatgpt-app-access
    registerDigitalOceanModelProvider(builtinModels(options)),
  );
}
