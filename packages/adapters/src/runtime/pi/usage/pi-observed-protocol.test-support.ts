import { protocolFixtureGateway } from "../../../koala-protocol.test-support.js";
import { observedPiStream as observed } from "./pi-usage.js";

/** Account usage for the synthetic provider responses through the normal streaming path. */
export function observedPiStream(...args: Parameters<typeof observed>) {
  args[7] = {
    ...args[7],
    gatewayScope: {
      gateway: protocolFixtureGateway,
      actor: { userId: "synthetic", spaceId: "synthetic" },
      method: "api-key",
      purpose: "protocollo simulato",
    },
  };
  return observed(...args);
}
