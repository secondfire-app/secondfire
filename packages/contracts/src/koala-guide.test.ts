import { describe, expect, it } from "vitest";
import { readGuideChapters } from "../../../scripts/koala-guide.mjs";
import {
  KOALA_GUIDE_CHAPTERS,
  koalaGuideAnchor,
  koalaGuideChapter,
  koalaGuideSearch,
  koalaGuideSkillBody,
} from "./koala-guide.js";

// Koala fork, Guida di Koala (21/11/2026): one source (docs/guida/*.md) for the «Guida» page and
// the built-in «Koala» skill.
describe("Guida di Koala", () => {
  it("is exactly the chapters of docs/guida: run `corepack pnpm koala:guida` after a change", () => {
    expect(KOALA_GUIDE_CHAPTERS).toEqual(readGuideChapters());
  });

  it("has the chapters the owner asked for, for people and for agents", () => {
    const people = KOALA_GUIDE_CHAPTERS.filter((c) => c.audience === "persone").map((c) => c.id);
    const agents = KOALA_GUIDE_CHAPTERS.filter((c) => c.audience === "agenti").map((c) => c.id);
    expect(people).toEqual([
      "primi-passi",
      "agenti",
      "chat",
      "team",
      "progetti",
      "conferme-e-approvazioni",
      "impostazioni",
      "johnny-e-assistenza",
      "novita",
      "memoria",
    ]);
    expect(agents).toEqual([
      "agenti-lavorare-con-le-persone",
      "agenti-quando-chiedere",
      "agenti-strumenti",
      "agenti-regole",
    ]);
  });

  it("names the main tools an agent needs and the rules it follows", () => {
    const tools = koalaGuideChapter("agenti-strumenti")?.body ?? "";
    for (const tool of [
      "add_chat_agent",
      "create_shared_chat",
      "create_team",
      "call_johnny",
      "remember",
      "shared/",
      "browser_navigate",
      "read_news",
      "cerca_memoria",
      "apri_fonte",
    ])
      expect(tools, tool).toContain(tool);
    const rules = koalaGuideChapter("agenti-regole")?.body ?? "";
    for (const part of ["Onestà sullo stato", "Niente ripieghi", "Lingua", "Privacy"])
      expect(rules, part).toContain(part);
  });

  it("says «agente», never «bot», and names no model", () => {
    for (const chapter of KOALA_GUIDE_CHAPTERS) {
      const text = `${chapter.title} ${chapter.summary} ${chapter.body}`;
      expect(text, chapter.id).not.toMatch(/\bbots?\b/i);
      expect(text, chapter.id).not.toMatch(
        /\b(claude|gpt|opus|sonnet|haiku|gemini|grok|llama|mistral|fable|chatgpt|openai|anthropic)\b/i,
      );
    }
  });

  it("marks what is still being built as «In arrivo»", () => {
    for (const chapter of KOALA_GUIDE_CHAPTERS.filter((c) => c.status === "in-arrivo"))
      expect(chapter.body, chapter.id).toMatch(/^\*\*In arrivo\.\*\*/);
    // Projects were installed on 21/11/2026: the chapter no longer says «In arrivo».
    expect(koalaGuideChapter("progetti")?.status).toBe("pronto");
    // Name and role arrived on 21/11/2026 too: nothing of the guide is «In arrivo» today.
    // Shared standalone skills were pending from 27/11/2026; ready again since the close of
    // round 12 (02/12/2026), with the Koala rules on who changes them.
    const agents = koalaGuideChapter("agenti")?.body ?? "";
    expect(agents).not.toContain("**In arrivo.**");
    const nameAndRole = agents.split("## Nome e ruolo\n")[1]?.split("\n## ")[0];
    expect(nameAndRole).toBeDefined();
    expect(nameAndRole).toContain("«Proponi un altro nome»");
    const shared = agents.split("## Competenze condivise\n")[1] ?? "";
    expect(shared).toContain("competenze scritte a mano");
    expect(shared).toContain("Un agente o una routine non la cambiano mai da soli");
  });

  it("refers only to chapters that exist", () => {
    const titles = new Set(KOALA_GUIDE_CHAPTERS.map((chapter) => chapter.title));
    for (const chapter of KOALA_GUIDE_CHAPTERS)
      for (const [, title] of chapter.body.matchAll(/capitolo «([^»]+)»/g))
        expect(titles.has(title!), `${chapter.id} → ${title}`).toBe(true);
  });

  it("finds chapters and parts by their words, with or without accents", () => {
    expect(koalaGuideSearch("novita")[0]?.chapter.id).toBe("novita");
    const shared = koalaGuideSearch("chat condivisa Jack");
    expect(shared.map((hit) => hit.chapter.id)).toContain("chat");
    expect(shared.find((hit) => hit.chapter.id === "chat")?.section).toBe("Chat condivisa");
    expect(koalaGuideSearch("Sempre per questo tipo")[0]?.chapter.id).toBe(
      "conferme-e-approvazioni",
    );
    expect(koalaGuideSearch("   ")).toEqual([]);
    expect(koalaGuideSearch("parola-che-non-esiste")).toEqual([]);
    expect(koalaGuideAnchor("Chat condivisa")).toBe("chat-condivisa");
    expect(koalaGuideAnchor("Chiamare qualcuno con «@»")).toBe("chiamare-qualcuno-con");
  });

  it("becomes the «Koala» skill with every chapter, agents first", () => {
    const body = koalaGuideSkillBody();
    expect(body.indexOf("## Come lavorare con le persone")).toBeLessThan(
      body.indexOf("## Primi passi"),
    );
    expect(body).toContain("## Progetti\n");
    // A chapter still being built says so in its title (an invented one: today none is).
    const first = KOALA_GUIDE_CHAPTERS[0]!;
    expect(
      koalaGuideSkillBody([{ ...first, title: "Capitolo inventato", status: "in-arrivo" }]),
    ).toContain("## Capitolo inventato (in arrivo)");
    expect(body).toContain("/app/guide/chat");
    // A chapter's own parts sit one level under the chapter.
    expect(body).toContain("### Chat condivisa");
  });
});
