import { AsyncLocalStorage } from "node:async_hooks";
import { ensureDynamicCatalogModel, subscriptionModelNeedsLookup } from "@secondfire/adapters";
import { withQueryTiming, withReadCache } from "@secondfire/db";

/** Leaves the send's transaction, so the lookup never holds its locks or its connection. */
class ImageModelLookupNeeded extends Error {
  constructor(
    readonly provider: string,
    readonly modelId: string,
  ) {
    super("This model must be looked up before its image is admitted.");
  }
}

const sending = new AsyncLocalStorage<Set<string>>();
const keyOf = (provider: string, modelId: string) => JSON.stringify([provider, modelId]);

/** Looks an unknown model up now, or once the send around it has left its transaction. */
export async function lookUpImageModel(provider: string, modelId: string): Promise<void> {
  const lookedUp = sending.getStore();
  if (!lookedUp) {
    await ensureDynamicCatalogModel(provider, modelId);
    return;
  }
  if (!lookedUp.has(keyOf(provider, modelId)) && subscriptionModelNeedsLookup(provider, modelId))
    throw new ImageModelLookupNeeded(provider, modelId);
}

/**
 * Runs a person's whole send, timed. Which model must read the picture is known only inside its
 * transaction, so a send that meets an unknown one rolls back, and starts again from its first
 * check after the lookup: while npm answered, the person may have lost the bot, or the bot its
 * model. Each model is looked up once, found or not. Every attempt opens its own read cache, so
 * the second one reads access again.
 */
export async function withImageModelLookup<T>(send: () => Promise<T>): Promise<T> {
  const lookedUp = new Set<string>();
  for (;;) {
    try {
      return await sending.run(lookedUp, () => withQueryTiming(() => withReadCache(send)));
    } catch (error) {
      if (!(error instanceof ImageModelLookupNeeded)) throw error;
      lookedUp.add(keyOf(error.provider, error.modelId));
      await ensureDynamicCatalogModel(error.provider, error.modelId);
    }
  }
}
