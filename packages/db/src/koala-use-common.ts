import { AsyncLocalStorage } from "node:async_hooks";

const publication = new AsyncLocalStorage<string>();

/** Server-only scope, entered after the existing approval effect has been claimed. */
export function koalaUseApprovedCommon<T>(runId: string, action: () => Promise<T>): Promise<T> {
  return publication.run(runId, action);
}

export function koalaUseIsApprovedCommon(runId: string): boolean {
  return publication.getStore() === runId;
}
