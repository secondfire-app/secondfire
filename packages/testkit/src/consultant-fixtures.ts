/** Legacy unit fixtures predate the additive consultant table. Keep the real boundary active:
 * these fixtures explicitly represent ordinary accounts; real Prisma clients are left intact. */
export function withEmptyConsultantAccounts<T>(value: T): T {
  const target = (value ?? {}) as object;
  const table = Reflect.get(target, "consultantAccount");
  if (typeof table?.findUnique === "function") return value;
  const empty = { findUnique: async () => null };
  return new Proxy(target, {
    get: (object, key, receiver) =>
      key === "consultantAccount" ? empty : Reflect.get(object, key, receiver),
  }) as T;
}
