import { vi } from "vitest";

// These protocol suites supply their own stream and inspect it synchronously, including broken
// iterators that deliberately omit result(). Tests of the gateway use the actual SDK contract.
vi.mock("../../../koala-model-gateway.js", async (original) => {
  const gateway = await original<typeof import("../../../koala-model-gateway.js")>();
  const koalaPiStream: typeof gateway.koalaPiStream = (scope, models, model, context, options) =>
    scope?.gateway
      ? gateway.koalaPiStream(scope, models, model, context, options)
      : models.streamSimple(model, context, options);
  return { ...gateway, koalaPiStream };
});
