// @vitest-environment node
import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { CONNECTOR_AUTH_UNAVAILABLE, MCP_OAUTH_CLIENT_REQUIRED } from "@rakazo/contracts";
import { MODEL_IMAGE_INPUT_ERROR } from "@rakazo/core";
import { messages as italianMessages } from "@rakazo/i18n/locales/it/messages.po";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { authErrorText, errorText } from "./user-error.js";

beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
});

describe("authErrorText", () => {
  it("asks for a valid email when the server rejects its format", () => {
    expect(authErrorText({ code: "INVALID_EMAIL" }, "Fallback")).toBe("Enter a valid email");
  });

  it("maps PASSWORD_AUTH_DISABLED before the server message", () => {
    expect(
      authErrorText({ code: "PASSWORD_AUTH_DISABLED", message: "Server message" }, "Fallback"),
    ).toBe("Password sign-in is turned off on this server");
  });

  it("maps email code failures", () => {
    expect(authErrorText({ code: "INVALID_OTP", message: "Invalid OTP" }, "Fallback")).toBe(
      "Invalid code",
    );
    for (const code of ["OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]) {
      expect(authErrorText({ code, message: "Server message" }, "Fallback")).toBe(
        "Request a new code",
      );
    }
  });

  it("replaces Better Auth's raw too-long password message with the limit", () => {
    expect(
      authErrorText({ code: "PASSWORD_TOO_LONG", message: "Password too long" }, "Fallback"),
    ).toBe("Password must be 128 characters or fewer");
  });

  it("says when a deactivated account tries to sign in", () => {
    expect(authErrorText({ code: "ACCOUNT_DEACTIVATED" }, "Fallback")).toBe(
      "This account is deactivated",
    );
  });

  it("keeps messages from older servers", () => {
    expect(authErrorText({ message: "Registration is closed" }, "Fallback")).toBe(
      "Registration is closed",
    );
  });
});

it("recognizes image compatibility errors from old clients and new servers", () => {
  expect(errorText(new Error(MODEL_IMAGE_INPUT_ERROR))).toBe(MODEL_IMAGE_INPUT_ERROR);
  expect(errorText(`  ${MODEL_IMAGE_INPUT_ERROR}  `)).toBe(MODEL_IMAGE_INPUT_ERROR);
});

it("shows copy for an app whose auth is not set up, never the provider response", () => {
  const error = Object.assign(new Error('400 {"error":{"slug":"ToolRouterV2_NoManagedAuth"}}'), {
    code: CONNECTOR_AUTH_UNAVAILABLE,
  });
  expect(errorText(error, "Could not connect")).toBe(
    "This app needs its own sign-in setup to connect.",
  );
});

it("asks for an OAuth client ID when the server cannot register one", () => {
  const error = Object.assign(new Error("Incompatible auth server"), {
    code: MCP_OAUTH_CLIENT_REQUIRED,
  });
  expect(errorText(error, "Could not sign in")).toBe("Needs an OAuth client ID");
});

afterEach(() => {
  i18n.activate("en");
});
it.each([
  [
    "it",
    "Questo fornitore o tipo di collegamento non è consentito. Collega un fornitore ammesso nelle Impostazioni.",
  ],
  [
    "en",
    "This provider or connection type is not allowed. Connect an allowed provider in Settings.",
  ],
])("translates the API policy error using the person's locale %s", (locale, expected) => {
  i18n.load(locale, locale === "it" ? (italianMessages as Messages) : {});
  i18n.activate(locale);
  expect(
    errorText(
      new Error(
        "This provider or connection type is not allowed. Connect an allowed provider in Settings.",
      ),
    ),
  ).toBe(expected);
});

it.each([
  ["it", "La trascrizione non è disponibile al momento. Riprova tra poco."],
  ["en", "Transcription is temporarily unavailable. Try again shortly."],
])("hides installation transcription details in %s", (locale, expected) => {
  i18n.load(locale, locale === "it" ? (italianMessages as Messages) : {});
  i18n.activate(locale);
  expect(
    errorText({
      code: "DEFAULT_TRANSCRIPTION_UNAVAILABLE",
      message: "http://127.0.0.1:9999/private",
    }),
  ).toBe(expected);
});

it.each([
  ["it", "Sto ancora trascrivendo, riprova fra poco."],
  ["en", "Still transcribing. Try again shortly."],
])("translates the shared transcription limit in %s", (locale, expected) => {
  i18n.load(locale, locale === "it" ? (italianMessages as Messages) : {});
  i18n.activate(locale);
  expect(errorText({ code: "DEFAULT_TRANSCRIPTION_BUSY", message: "upstream detail" })).toBe(
    expected,
  );
});
