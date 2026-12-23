import { serve } from "@hono/node-server";
import { gatewayModels, gatewayProviders, loopbackEndpoint } from "./config.js";
import { createSecondfireGateway } from "./gateway.js";

const endpoint = new URL(loopbackEndpoint(process.env.RAKAZO_LOCAL_MODELS_URL ?? "", "/v1"));
const models = gatewayModels();
if (!models) throw new Error("Secondfire Gateway requires SECONDFIRE_GATEWAY_MODELS");

const app = createSecondfireGateway({
  token: process.env.RAKAZO_LOCAL_MODELS_API_KEY ?? "",
  models,
  allowedProviders: gatewayProviders(),
  record: (receipt) => process.stdout.write(`${JSON.stringify(receipt)}\n`),
});
serve({ fetch: app.fetch, hostname: endpoint.hostname, port: Number(endpoint.port) });
