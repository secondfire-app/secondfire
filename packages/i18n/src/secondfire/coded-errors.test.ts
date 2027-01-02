import { i18n } from "@lingui/core";
import {
  ATTACHMENT_UPLOAD_INVALID,
  ATTACHMENT_UPLOAD_RATE_LIMITED,
  SPEECH_MODEL_DOWNLOAD,
  SPEECH_MODEL_INTEGRITY,
  speechModelFailure,
} from "@secondfire/core";
import { afterEach, expect, it } from "vitest";
import catalog from "../../secondfire/messages.json" with { type: "json" };
import { errorText } from "../user-error.js";

const italian = Object.fromEntries(
  Object.entries(catalog.it).map(([id, { translation }]) => [id, translation]),
);

afterEach(() => i18n.loadAndActivate({ locale: "en", messages: {} }));

it("translates attachment and speech codes in Italian and hides engine names", () => {
  i18n.loadAndActivate({ locale: "it", messages: italian });
  const upload = errorText(ATTACHMENT_UPLOAD_RATE_LIMITED);
  const invalid = errorText(ATTACHMENT_UPLOAD_INVALID);
  const speech = errorText(SPEECH_MODEL_INTEGRITY);
  const leaked = speechModelFailure(
    new Error("TinyASR model integrity check failed for en-ru-uk.tzf."),
  );
  const download = errorText(leaked);
  expect(upload).toContain("Troppe richieste");
  expect(upload).not.toContain("ATTACHMENT_");
  expect(invalid).toContain("non è valido");
  expect(speech).toContain("dettatura");
  expect(speech).not.toMatch(/TinyASR|\.tzf|\.onnx/i);
  expect(leaked.message).toBe(SPEECH_MODEL_INTEGRITY);
  expect(download).toContain("dettatura");
  expect(download).not.toMatch(/TinyASR|\.tzf|\.onnx/i);
  expect(catalog.it["6PXkS6"]?.translation).toBe("Cache del prompt azzerata");
  expect(catalog.it.Ni8k9m?.translation).toContain("Cambiare modello");
  expect(catalog.it["CPfur-"]?.translation).toContain("Riprova");
  expect(catalog.it.jzYFVO?.translation).toContain("credenziali");
  expect(catalog.it["5Rf9e8"]?.translation).toContain("IA inclusa");
  expect(catalog.it.EmLk7m?.translation).toContain("prova gratuita");
});

it("turns a native speech failure into a code", () => {
  const failed = speechModelFailure(new Error("Could not decompress TinyASR model."));
  expect(failed.message).toBe("SPEECH_MODEL_UNPACK");
  expect(speechModelFailure(new Error(SPEECH_MODEL_DOWNLOAD)).message).toBe(SPEECH_MODEL_DOWNLOAD);
});
