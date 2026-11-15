import { AsyncLocalStorage } from "node:async_hooks";

type RequestScope = { accounts?: Map<string, Promise<boolean>> };
const request = new AsyncLocalStorage<RequestScope>();
/** Classification expires when the request ends, including for detached continuations. */
export function withConsultantRequest<T>(work: () => Promise<T>): Promise<T> {
  const scope: RequestScope = { accounts: new Map() };
  return request.run(scope, async () => {
    try {
      return await work();
    } finally {
      scope.accounts = undefined;
    }
  });
}
export function consultantRequestAccount(userId: string, read: () => Promise<boolean>) {
  const accounts = request.getStore()?.accounts;
  if (!accounts) return read();
  let result = accounts.get(userId);
  if (!result) {
    result = read();
    accounts.set(userId, result);
  }
  return result;
}
