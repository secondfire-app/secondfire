import { afterEach, describe, expect, it } from "vitest";
import { isWebAliasRestricted, setWebAliasRestricted } from "./secondfire-web-alias-ui";

afterEach(() => {
  setWebAliasRestricted(false);
});

describe("koala-web-alias-ui", () => {
  it("defaults to false for canonical sessions and updates reactively", () => {
    expect(isWebAliasRestricted()).toBe(false);
    setWebAliasRestricted(true);
    expect(isWebAliasRestricted()).toBe(true);
    setWebAliasRestricted(false);
    expect(isWebAliasRestricted()).toBe(false);
  });
});
