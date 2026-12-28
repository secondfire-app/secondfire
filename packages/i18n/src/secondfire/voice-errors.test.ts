import { i18n } from "@lingui/core";
import { afterEach, expect, it } from "vitest";
import catalog from "../../secondfire/messages.json" with { type: "json" };
import { errorText, liveVoiceErrorText } from "../user-error.js";

afterEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

it.each(["it", "en"])("keeps live errors distinct from ordinary errors in %s", (locale) => {
  const italian = locale === "it";
  i18n.loadAndActivate({
    locale,
    messages: italian
      ? Object.fromEntries(
          Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
        )
      : {},
  });
  expect(
    errorText({
      message: "Sign in to ChatGPT again in Models settings.",
      code: "VOICE_KEY_REJECTED",
    }),
  ).toContain(italian ? "Accedi di nuovo" : "Sign in to ChatGPT");
  expect(liveVoiceErrorText("Unexpected provider detail")).toBe(
    italian
      ? "Chiamata vocale non riuscita. Prova a richiamare."
      : "The voice call failed. Try calling again.",
  );
  expect(liveVoiceErrorText()).toBeUndefined();
  expect(errorText("Unexpected provider detail")).toBe("Unexpected provider detail");
});

it.each([
  [
    "Your ChatGPT plan has no voice time left for now. Try again later, or choose another call model in Voice settings.",
    "Hai esaurito",
  ],
  [
    "ChatGPT refused the call. Your plan may not include GPT Live, or its voice time is used up. Choose another call model in Voice settings.",
    "ha rifiutato",
  ],
  [
    "This server couldn't keep an audio connection to ChatGPT. Its network may block outgoing UDP traffic.",
    "collegamento audio",
  ],
  ["The call reached the longest time the voice service allows.", "durata massima"],
  ["The voice service ended the call because of its content rules.", "regole sui contenuti"],
  ["The voice service ended the call.", "ha terminato"],
  ["The voice service is not responding. Try again in a moment.", "non risponde"],
  ["Connect OpenAI Codex in Models settings.", "Accedi di nuovo"],
])("explains %s in Italian", (message, reason) => {
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
    ),
  });
  expect(liveVoiceErrorText(message)).toContain(reason);
});
