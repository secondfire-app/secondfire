import { AsyncLocalStorage } from "node:async_hooks";

const request = new AsyncLocalStorage<{
  accounts: Map<string, Promise<boolean>>;
  sessions: Map<string, Promise<unknown>>;
}>();
/** Classification lives only for this request, never across sessions or stream rechecks. */
export function withConsultantRequest<T>(work: () => T): T {
  return request.run({ accounts: new Map(), sessions: new Map() }, work);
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
/** Reuse the authoritative adapter read, including auth routes that resolve their own session. */
export function consultantRequestSession<T>(token: string, read: () => Promise<T>): Promise<T> {
  const sessions = request.getStore()?.sessions;
  if (!sessions) return read();
  let result = sessions.get(token);
  if (!result) {
    result = read();
    sessions.set(token, result);
  }
  return result as Promise<T>;
}
