// @vitest-environment jsdom
import { afterEach, expect, it } from "vitest";
import { activateUiLocale, resetI18nForTests } from "./locale/i18n";
import { authErrorText, errorText } from "./query/user-error";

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

it("translates RPC errors shown by model, computer and memory settings", async () => {
  await activateUiLocale("it");
  expect(errorText(new Error("Connection not found"))).toBe("Collegamento non trovato");
  expect(errorText(new Error("Unknown model for that connection"))).toBe(
    "Modello sconosciuto per questo collegamento",
  );
  expect(errorText(new Error("The bot is waiting for someone else"))).toBe(
    "L'agente attende una risposta da un'altra persona",
  );
  expect(errorText(new Error("Computer is busy"))).toBe("Il computer è occupato");
  expect(
    errorText(new Error("rakazo-shared and IDs starting with bot- are reserved for Rakazo.")),
  ).toBe("rakazo-shared e gli ID che iniziano con bot- sono riservati a Koala.");
});
