import { i18n } from "@lingui/core";
import catalog from "@secondfire/i18n/secondfire-catalog" with { type: "json" };
import { afterEach, expect, it } from "vitest";
import { authResponseErrorText } from "./user-error";

afterEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

it("says a wrong password in Italian, whatever the server wrote", () => {
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
    ),
  });
  expect(
    authResponseErrorText(401, {
      code: "INVALID_EMAIL_OR_PASSWORD",
      message: "Invalid email or password",
    }),
  ).toBe("Email o password non corretta.");
  expect(
    authResponseErrorText(400, { code: "INVALID_PASSWORD", message: "Invalid password" }),
  ).toBe("Password non corretta.");
});
