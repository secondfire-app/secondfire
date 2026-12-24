import { expect, it } from "vitest";
import { desktopOAuthCode } from "./desktop.js";

it("hands the issued registration on with the code", () => {
  const value = desktopOAuthCode({ code: "a+b", state: "state-fake", clientId: "app-fake" });
  expect(Object.fromEntries(new URLSearchParams(value))).toEqual({
    code: "a+b",
    state: "state-fake",
    client_id: "app-fake",
  });
});
