import { describe, expect, it } from "vitest";
import {
  describeFreefallAction,
  isFreefallEnabled,
  isFreefallProposedTool,
  SECONDFIRE_FREEFALL_PROPOSED_TOOLS,
  SECONDFIRE_FREEFALL_READ_ONLY_TOOLS,
} from "./secondfire-freefall.js";

describe("secondfire freefall", () => {
  it("enables only when both pilot and COMPUTER_LAB flags are set to 1", () => {
    expect(isFreefallEnabled({})).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_COMPUTER_LAB: "1" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "0" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "1" })).toBe(true);
  });

  it("classifies mutating computer tools as proposed and read-only tools as free", () => {
    for (const tool of [
      "computer_act",
      "open_path",
      "launch_app",
      "shell",
      "browser_navigate",
      "browser_act",
      "write_file",
    ]) {
      expect(isFreefallProposedTool(tool)).toBe(true);
      expect(SECONDFIRE_FREEFALL_PROPOSED_TOOLS.has(tool)).toBe(true);
    }
    for (const tool of ["computer_observe", "browser_snapshot", "list_files", "read_file"]) {
      expect(isFreefallProposedTool(tool)).toBe(false);
      expect(SECONDFIRE_FREEFALL_READ_ONLY_TOOLS.has(tool)).toBe(true);
    }
  });

  it("describes browser, desktop, file, app, and shell actions in plain Italian without raw ids", () => {
    expect(describeFreefallAction("browser_navigate", { url: "https://www.example.com/" })).toEqual(
      { title: "Apri la pagina example.com" },
    );
    expect(
      describeFreefallAction("browser_navigate", { url: "https://example.com/docs/intro" }),
    ).toEqual({
      title: "Apri la pagina example.com",
      detail: "https://example.com/docs/intro",
      detailFormat: "text",
    });

    const labels = new Map([
      ["e12", "Invia"],
      ["e4", "Email"],
    ]);
    expect(
      describeFreefallAction("browser_act", { actions: [{ kind: "click", ref: "e12" }] }, [], {
        elementLabels: labels,
      }),
    ).toEqual({ title: "Clicca su Invia" });

    // Never expose raw internal element refs like e99 when no label is known.
    const unknownClick = describeFreefallAction("browser_act", {
      actions: [{ kind: "click", ref: "e99" }],
    });
    expect(unknownClick.title).toBe("Clicca nella pagina");
    expect(unknownClick.title).not.toContain("e99");

    expect(
      describeFreefallAction(
        "browser_act",
        {
          actions: [
            { kind: "fill", ref: "e4", text: "mario@example.com" },
            { kind: "click", ref: "e12" },
          ],
        },
        [],
        { elementLabels: labels },
      ),
    ).toEqual({
      title: "Scrivi «mario@example.com» in Email (+1 altra azione)",
      detail: "Scrivi «mario@example.com» in Email\nClicca su Invia",
      detailFormat: "text",
    });

    expect(
      describeFreefallAction("computer_act", {
        actions: [{ kind: "scroll", direction: "down", amount: 3 }],
      }),
    ).toEqual({ title: "Scorri verso il basso" });

    expect(
      describeFreefallAction("computer_act", {
        actions: [{ kind: "key", key: "Return", modifiers: ["ctrl"] }],
      }),
    ).toEqual({ title: "Premi Ctrl+Invio" });

    expect(describeFreefallAction("open_path", { path: "docs/report.pdf" })).toEqual({
      title: "Apri il file report.pdf",
      detail: "docs/report.pdf",
      detailFormat: "text",
    });
    expect(describeFreefallAction("open_path", { path: "https://example.com" })).toEqual({
      title: "Apri la pagina example.com",
    });
    expect(
      describeFreefallAction("launch_app", { application: "Chromium", uri: "https://example.com" }),
    ).toEqual({ title: "Apri example.com in Chromium" });
    expect(describeFreefallAction("write_file", { path: "notes/todo.txt", content: "ok" })).toEqual(
      {
        title: "Salva il file todo.txt",
        detail: "notes/todo.txt",
        detailFormat: "text",
      },
    );
    expect(describeFreefallAction("shell", { command: "ls -la", cwd: "docs" })).toEqual({
      title: "Esegui il comando: ls -la",
      detail: "cd docs\nls -la",
      detailFormat: "code",
    });
  });

  it("redacts run secrets from proposal titles and details", () => {
    const described = describeFreefallAction(
      "shell",
      { command: "curl -H 'Authorization: Bearer tok_super_secret_123' https://example.com" },
      ["tok_super_secret_123"],
    );
    expect(described.title).not.toContain("tok_super_secret_123");
    expect(described.detail ?? "").not.toContain("tok_super_secret_123");
  });
});
