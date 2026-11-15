// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { activateUiLocale, resetI18nForTests } from "./i18n";
import { authErrorText, errorText } from "./user-error";

afterEach(() => resetI18nForTests());

it("translates upstream sign-in errors without changing their response contract", async () => {
  await activateUiLocale("it");
  expect(authErrorText({ message: "Browser sign-in required" }, "fallback")).toBe(
    "Apri il browser per accedere",
  );
  expect(authErrorText({ message: "Invalid authorizationURL" }, "fallback")).toBe(
    "Link di accesso non valido. Riprova.",
  );
});

it("translates RPC errors shown by model and computer settings", async () => {
  await activateUiLocale("it");
  expect(errorText(new Error("Connection not found"))).toBe("Collegamento non trovato");
  expect(errorText(new Error("Unknown model for that connection"))).toBe(
    "Modello non disponibile per questo collegamento",
  );
  expect(errorText(new Error("The bot is waiting for someone else"))).toBe(
    "L’agente attende una risposta da un’altra persona",
  );
  expect(errorText(new Error("Computer is busy"))).toBe("Il computer è occupato");
});
