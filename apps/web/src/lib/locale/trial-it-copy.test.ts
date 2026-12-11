// @vitest-environment node

import { fileURLToPath } from "node:url";
import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { compileKoalaCatalog } from "@rakazo/i18n/koala-compile-catalog";
import { afterEach, beforeAll, expect, it } from "vitest";

let messages: Messages;

beforeAll(async () => {
  const filename = fileURLToPath(
    new URL("../../../../../packages/i18n/locales/it/messages.po", import.meta.url),
  );
  const { source } = await compileKoalaCatalog(filename);
  const moduleUrl = `data:text/javascript,${encodeURIComponent(source)}`;
  ({ messages } = await import(/* @vite-ignore */ moduleUrl));
});

afterEach(() => {
  i18n.loadAndActivate({ locale: "en", messages: {} });
});

function italian() {
  i18n.loadAndActivate({ locale: "it", messages });
}

it("names the bot style Koala in Italian", () => {
  italian();
  expect(t`Rakazo`).toBe("Koala");
  expect(t`Original`).toBe("Originale");
});

it("distinguishes Tasks from Activity in Italian", () => {
  italian();
  expect(t`Tasks`).toBe("Compiti");
  expect(t`Activity`).toBe("Attività");
  expect(t`All tasks`).toBe("Tutti i compiti");
});

it("translates shared memory labels into Italian", () => {
  italian();
  expect(t`Shared memory`).toBe("Memoria condivisa");
  expect(t`Every bot in a space reads its memory and keeps it up to date.`).toBe(
    "Ogni bot di uno spazio legge questa memoria e la tiene aggiornata.",
  );
  expect(t`Every bot reads this memory and keeps it up to date.`).toBe(
    "Ogni bot legge questa memoria e la tiene aggiornata.",
  );
  expect(t`Main memory`).toBe("Memoria principale");
  expect(t`Archive`).toBe("Archivia");
  expect(t({ message: "Archive", context: "memory document" })).toBe("Archivio");
  expect(t`Archived bots`).toBe("Bot archiviati");
  expect(t`Open Rakazo`).toBe("Apri Koala Team");
  expect(t`Not reviewed by Rakazo. Review the source before adding.`).toBe(
    "Non verificato da Koala Team. Controlla la fonte prima di aggiungerla.",
  );
  const plural = Object.entries(messages).find(([, value]) => {
    const text = JSON.stringify(value);
    return text.includes('"plural"') && text.includes('" memoria"');
  });
  expect(plural).toBeTruthy();
  const count = (value: number) =>
    i18n._({
      id: plural?.[0] ?? "",
      message: "{0, plural, one {# memory} other {# memories}}",
      values: { 0: value },
    });
  expect(count(1)).toBe("1 memoria");
  expect(count(3)).toBe("3 memorie");
});
