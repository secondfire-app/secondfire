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
  expect(liveVoiceErrorText("Unexpected provider detail")).toBe("Unexpected provider detail");
  expect(liveVoiceErrorText("")).toBeUndefined();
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
  ["Connect ChatGPT in Models settings first.", "Accedi di nuovo"],
  ["Connect OpenAI Codex in Models settings first.", "Accedi di nuovo"],
  [
    "ChatGPT didn't accept the Models connection for voice. Disconnect and paste an API key.",
    "Accedi di nuovo",
  ],
  ["ChatGPT says this account is out of credit.", "ChatGPT ha esaurito il credito"],
  [
    "xAI didn't accept the Models connection for voice. Disconnect and paste an API key.",
    "Scollega",
  ],
  [
    "This OpenAI account has no access to GPT Live 1.2. Choose another call model in Voice settings, or use another key.",
    "accesso a GPT Live 1.2",
  ],
  [
    "Connect a realtime voice provider (OpenAI, xAI) in Voice settings.",
    "in tempo reale (OpenAI, xAI)",
  ],
  ["Live voice is unavailable. The call will continue in turns.", "continua a turni"],
  [
    "The call ended while you were disconnected. Anything still being worked on will appear in the chat.",
    "nella chat",
  ],
])("explains %s in Italian", (message, reason) => {
  i18n.loadAndActivate({
    locale: "it",
    messages: Object.fromEntries(
      Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
    ),
  });
  expect(liveVoiceErrorText(message)).toContain(reason);
});
