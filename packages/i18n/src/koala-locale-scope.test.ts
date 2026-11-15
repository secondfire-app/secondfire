import { expect, it } from "vitest";
import { createLocaleScope } from "./koala-locale-scope";

it("uses collision-free SecureStore keys for each user and server", () => {
  const scope = createLocaleScope();
  const keys = new Set<string>();
  for (const [user, server] of [
    ["a.b", "c"],
    ["b", "c.a"],
    ["è/用户", "https://example.test"],
  ]) {
    scope.setUser(user!, server);
    expect(scope.key()).toMatch(/^[a-zA-Z0-9._-]+$/);
    keys.add(scope.key()!);
  }
  expect(keys.size).toBe(3);
  scope.setUser(null);
  expect(scope.key()).toBeNull();
});

it("invalidates pending work only when the identity changes", () => {
  const scope = createLocaleScope();
  scope.setUser("alice");
  const generation = scope.generation();
  scope.setUser("alice");
  expect(scope.generation()).toBe(generation);
  scope.setUser("bob");
  expect(scope.generation()).toBeGreaterThan(generation);
});
