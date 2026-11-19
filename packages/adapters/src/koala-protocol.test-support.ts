import { KoalaModelGateway, koalaUnclassifiedRule } from "./koala-model-gateway.js";

/** Protocol fixtures use invented model IDs and wire responses. Admission has its own integration suites. */
class ProtocolFixtureGateway extends KoalaModelGateway {
  constructor() {
    super({ begin: async () => {}, end: async () => {} }, koalaUnclassifiedRule);
  }
  override async begin() {
    return async () => {};
  }
}
export const protocolFixtureGateway = new ProtocolFixtureGateway();

export const protocolFixtureScope = {
  gateway: protocolFixtureGateway,
  actor: { userId: "test-user", spaceId: "test-space" },
  purpose: "prova",
  method: "api-key" as const,
};
