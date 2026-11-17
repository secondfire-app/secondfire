import { AsyncLocalStorage } from "node:async_hooks";

const operation = new AsyncLocalStorage<WeakMap<object, Map<string, Promise<unknown>>>>();

/** Cache only within one assembly or tool call. The next call always resolves live sharing again. */
export function koalaUseOperation<T>(action: () => Promise<T>): Promise<T> {
  return operation.getStore() ? action() : operation.run(new WeakMap(), action);
}

export function koalaUseOperationMemo<T>(
  db: object,
  key: string,
  action: () => Promise<T>,
  enabled = true,
): Promise<T> {
  const current = enabled ? operation.getStore() : undefined;
  if (!current) return action();
  let values = current.get(db);
  if (!values) {
    values = new Map();
    current.set(db, values);
  }
  let value = values.get(key) as Promise<T> | undefined;
  if (!value) {
    value = action();
    values.set(key, value);
  }
  return value;
}
