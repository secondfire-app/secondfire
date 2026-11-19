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
