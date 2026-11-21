import type { ThreadMessage } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { koalaChatMarkdown, koalaExportFileName } from "./koala-chat-export";

/** Koala fork, chat nella barra: «Esporta» writes names, roles, times and attachments. */
const message = (seq: number, extra: Partial<ThreadMessage>): ThreadMessage => ({
  id: `m${seq}`,
  threadId: "t",
  seq,
  role: "bot",
  blocks: [],
  createdAt: `2026-11-21T1${seq}:00:00Z`,
  ...extra,
});

describe("koalaChatMarkdown", () => {
  const text = koalaChatMarkdown({
    title: "Preventivo per la home",
    subtitle: "Chat con Mario",
    exportedAt: new Date("2026-11-21T18:00:00Z"),
    locale: "it",
    meId: "marta",
    messages: [
      message(2, { botId: "mario", blocks: [{ kind: "text", text: "Ecco il preventivo." }] }),
      message(1, {
        role: "user",
        author: { id: "marta", name: "Marta" },
        blocks: [
          { kind: "text", text: "Quanto costa?" },
          {
            kind: "file",
            artifactId: "a1",
            mimeType: "application/pdf",
            name: "brief.pdf",
            size: 10,
          },
        ],
      }),
      message(3, { role: "user", author: { id: "jack", name: "Jack" }, blocks: [] }),
      message(4, {
        botId: "giulia",
        blocks: [{ kind: "progress", text: "inner work" } as never],
      }),
      message(5, { botId: "giulia", blocks: [{ kind: "text", text: "Disegno pronto." }] }),
    ],
    agent: (botId) =>
      botId === "mario" ? { name: "Mario", role: "Coordinatore" } : { name: "Giulia", role: "" },
    labels: { exported: "Esportata il", attachments: "Allegati", you: "Marta", system: "Koala" },
  });

  it("writes the title, who wrote and when, in the chat's order", () => {
    expect(text.startsWith("# Preventivo per la home\n\nChat con Mario")).toBe(true);
    expect(text.indexOf("Quanto costa?")).toBeLessThan(text.indexOf("Ecco il preventivo."));
    expect(text).toContain("**Marta** · 21 novembre 2026");
    expect(text).toContain("**Mario (Coordinatore)** ·");
    expect(text).toContain("**Giulia** ·");
  });

  it("lists attachments by name and leaves out empty and inner messages", () => {
    expect(text).toContain("Allegati:\n- brief.pdf");
    expect(text).not.toContain("Jack");
    expect(text).not.toContain("inner work");
  });

  it("names the file after the chat and the day", () => {
    expect(koalaExportFileName("Preventivo per la home!", new Date("2026-11-21T10:00:00Z"))).toBe(
      "preventivo-per-la-home-2026-11-21.md",
    );
    expect(koalaExportFileName("???", new Date("2026-11-21T10:00:00Z"))).toBe("chat-2026-11-21.md");
  });
});
