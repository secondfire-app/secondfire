import { i18n } from "@lingui/core";
import {
  HOSTED_MODEL_CREDITS_REQUIRED_ERROR,
  MODEL_OUTPUT_CUT_ERROR,
  MODEL_REQUEST_LIMIT_ERROR,
  normalizeRunError,
  UNAVAILABLE_SUBSCRIPTION_MESSAGE,
} from "@rakazo/core";
import { afterEach, expect, it } from "vitest";
import { messages as italianMessages } from "../locales/it/messages.po";
import { translateRunError } from "./run-error";

it.each([
  ["it", "Questo collegamento non è più disponibile: usa una chiave API"],
  ["en", "This connection is no longer available: use an API key"],
  ["de", "Diese Verbindung ist nicht mehr verfügbar: Verwende einen API-Schlüssel"],
])("translates the retired connection and preserves recovery in %s", (locale, summary) => {
  i18n.load(locale, {});
  i18n.activate(locale);
  expect(normalizeRunError(UNAVAILABLE_SUBSCRIPTION_MESSAGE, translateRunError)).toMatchObject({
    summary,
    recovery: "connection",
  });
});

afterEach(() => {
  i18n.activate("en");
});

it("preserves stored credit error identity, translation and connection recovery", () => {
  const original = "Connect your own API key in Models or choose Rakazo credits in Billing.";
  expect(HOSTED_MODEL_CREDITS_REQUIRED_ERROR).toBe(original);
  i18n.load("de", { [original]: "Verbinde einen API-Schlüssel oder verwende Koala-Guthaben." });
  i18n.activate("de");
  expect(normalizeRunError(original, translateRunError)).toMatchObject({
    summary: "Verbinde einen API-Schlüssel oder verwende Koala-Guthaben.",
    recovery: "connection",
  });
  expect(normalizeRunError(original).summary).toBe(
    "Connect your own API key in Models or choose Koala credits in Billing.",
  );
});

it("translates connection limits while keeping model recovery", () => {
  const translated = "Das Anfragelimit dieser Verbindung ist zu niedrig. Wähle ein anderes Modell.";
  i18n.load("de", { [MODEL_REQUEST_LIMIT_ERROR]: translated });
  i18n.activate("de");
  expect(
    normalizeRunError(MODEL_REQUEST_LIMIT_ERROR, translateRunError, i18n.locale),
  ).toMatchObject({
    summary: translated,
    recovery: "model",
  });
});

it("uses the active Lingui catalog for shared run errors", () => {
  i18n.load("de", {
    "Your model provider": "Dein Modellanbieter",
    "{provider} is rate limiting requests. Try again shortly.":
      "{provider} drosselt Anfragen. Versuche es gleich noch einmal.",
  });
  i18n.activate("de");
  expect(
    normalizeRunError(
      '429: {"message":"API key rate limit exceeded"}',
      translateRunError,
      i18n.locale,
    ).summary,
  ).toBe("Dein Modellanbieter drosselt Anfragen. Versuche es gleich noch einmal.");
});

it("translates the summary of a reply cut off at the output limit", () => {
  i18n.load("de", {
    [MODEL_OUTPUT_CUT_ERROR]:
      "Das Modell hat sein Ausgabelimit erreicht, bevor es die Antwort fertig geschrieben hat.",
  });
  i18n.activate("de");
  expect(normalizeRunError(MODEL_OUTPUT_CUT_ERROR, translateRunError, i18n.locale)).toMatchObject({
    summary:
      "Das Modell hat sein Ausgabelimit erreicht, bevor es die Antwort fertig geschrieben hat.",
    recovery: "model",
  });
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
])("translates the provider policy error and connection recovery in %s", (locale, summary) => {
  i18n.load(locale, locale === "it" ? italianMessages : {});
  i18n.activate(locale);
  expect(
    normalizeRunError(
      "This provider or connection type is not allowed. Connect an allowed provider in Settings.",
      translateRunError,
    ),
  ).toMatchObject({ summary, recovery: "connection" });
});

it("reads the operator policy translation from the active Lingui catalog", () => {
  const original =
    "This provider or connection type is not allowed. Connect an allowed provider in Settings.";
  i18n.load("it", { [original]: "Messaggio dal catalogo di prova" });
  i18n.activate("it");
  expect(translateRunError(original)).toBe("Messaggio dal catalogo di prova");
});

it("translates the summary of an internal server error", () => {
  i18n.load("de", {
    "Something went wrong. Try again.": "Etwas ist schiefgelaufen. Versuche es erneut.",
  });
  i18n.activate("de");
  expect(normalizeRunError("Internal server error", translateRunError, i18n.locale)).toMatchObject({
    summary: "Etwas ist schiefgelaufen. Versuche es erneut.",
    details: "Internal server error",
  });
});

it("keeps the English summary of an internal server error when nothing is translated", () => {
  expect(normalizeRunError("Internal server error", translateRunError, "en").summary).toBe(
    "Something went wrong. Try again.",
  );
});
