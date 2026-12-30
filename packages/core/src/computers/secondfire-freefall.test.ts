import { afterEach, describe, expect, it, vi } from "vitest";
import {
  describeFreefallAction,
  freefallOnceOnly,
  isFreefallEnabled,
  isFreefallProposedAction,
  SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS,
  SECONDFIRE_FREEFALL_PROPOSED_TOOLS,
  SECONDFIRE_FREEFALL_READ_ONLY_TOOLS,
} from "./secondfire-freefall.js";

afterEach(() => vi.unstubAllEnvs());

describe("secondfire freefall", () => {
  it.each([
    { pilot: "1", lab: "1", reply: true, others: true },
    { pilot: "1", lab: "0", reply: true, others: false },
    { pilot: "0", lab: "1", reply: false, others: false },
  ])("needs fresh consent with Pilot $pilot and the lab $lab", ({ pilot, lab, reply, others }) => {
    vi.stubEnv("SECONDFIRE_PILOT", pilot);
    vi.stubEnv("SECONDFIRE_COMPUTER_LAB", lab);
    expect(freefallOnceOnly("reply_business_chat")).toBe(reply);
    for (const name of ["send_email", "send_mac_message", "paid_request", "forget_memory"])
      expect(freefallOnceOnly(name)).toBe(others);
    expect(freefallOnceOnly("shell")).toBe(false);
  });

  it("enables only when both pilot and COMPUTER_LAB flags are set to 1", () => {
    expect(isFreefallEnabled({})).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_COMPUTER_LAB: "1" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "0" })).toBe(false);
    expect(isFreefallEnabled({ SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "1" })).toBe(true);
  });

  it("classifies mutating tools, render_plot writes, and command watches as proposed while reads and user-computer tools stay free", () => {
    for (const tool of [
      "computer_act",
      "open_path",
      "launch_app",
      "shell",
      "browser_navigate",
      "browser_act",
      "write_file",
    ]) {
      expect(isFreefallProposedAction(tool)).toBe(true);
      expect(SECONDFIRE_FREEFALL_PROPOSED_TOOLS.has(tool)).toBe(true);
    }
    for (const tool of ["computer_observe", "browser_snapshot", "list_files", "read_file"]) {
      expect(isFreefallProposedAction(tool)).toBe(false);
      expect(SECONDFIRE_FREEFALL_READ_ONLY_TOOLS.has(tool)).toBe(true);
    }
    expect(isFreefallProposedAction("render_plot", { spec: { type: "bar" } })).toBe(true);
    expect(isFreefallProposedAction("render_plot", { spec: [] })).toBe(true);
    expect(isFreefallProposedAction("render_plot", { help: true })).toBe(false);
    expect(isFreefallProposedAction("render_plot", { charts: "bar" })).toBe(false);
    expect(
      isFreefallProposedAction("schedule_create", {
        watch: { kind: "command", command: "ls -la" },
      }),
    ).toBe(true);
    expect(
      isFreefallProposedAction("schedule_create", {
        watch: JSON.stringify({ kind: "command", command: "ls -la", everyMinutes: 10 }),
      }),
    ).toBe(true);
    expect(
      isFreefallProposedAction("schedule_update", {
        watch: { kind: "command", command: "ls -la" },
      }),
    ).toBe(true);
    expect(
      isFreefallProposedAction("schedule_update", {
        watch: JSON.stringify({ kind: "command", command: "ls -la" }),
      }),
    ).toBe(true);
    expect(
      isFreefallProposedAction("schedule_create", {
        watch: JSON.stringify({ kind: "http", url: "https://example.com" }),
      }),
    ).toBe(false);
    expect(isFreefallProposedAction("schedule_create", { watch: "{not-json" })).toBe(false);
    expect(
      isFreefallProposedAction("schedule_create", {
        cron: "0 9 * * *",
        prompt: "Check in",
      }),
    ).toBe(false);
    expect(
      isFreefallProposedAction("schedule_create", {
        watch: { kind: "http", url: "https://example.com" },
      }),
    ).toBe(false);
    expect(isFreefallProposedAction("user_computer_act")).toBe(false);
    expect(isFreefallProposedAction("user_computer_shell")).toBe(false);
    expect(isFreefallProposedAction("sandbox")).toBe(false);
  });

  it("describes browser, desktop, file, app, shell, render_plot, and command-watch actions in plain Italian without hiding content", () => {
    expect(describeFreefallAction("browser_navigate", { url: "https://www.example.com/" })).toEqual(
      {
        title: "Apri la pagina example.com",
        detail: "https://www.example.com/",
        detailFormat: "text",
      },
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
    ).toEqual({ title: "Clicca su “Invia”" });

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
      title: "Scrivi «mario@example.com» in “Email” (+1 altra azione)",
      detail: "1. Scrivi «mario@example.com» in “Email”\n2. Clicca su “Invia”",
      detailFormat: "text",
    });

    // Desktop click shows coordinates so the user never confirms a blind click.
    expect(
      describeFreefallAction("computer_act", {
        actions: [{ kind: "click", x: 640, y: 420 }],
      }),
    ).toEqual({ title: "Clicca sullo schermo a (640, 420)" });

    expect(
      describeFreefallAction("computer_act", {
        actions: [{ kind: "scroll", direction: "down", x: 300, y: 200, amount: 3 }],
      }),
    ).toEqual({ title: "Scorri verso il basso a (300, 200) (3)" });

    expect(
      describeFreefallAction("computer_act", {
        actions: [{ kind: "key", key: "Return", modifiers: ["ctrl"] }],
      }),
    ).toEqual({ title: "Premi Ctrl+Invio" });

    // Typed text > 40 chars or with newlines exposes visible line breaks and full text in detail.
    const multiLineTyped =
      "Prima riga di testo molto lunga che supera quaranta caratteri\nSeconda riga con Invio";
    const typedDesc = describeFreefallAction("computer_act", {
      actions: [{ kind: "type", text: multiLineTyped }],
    });
    expect(typedDesc.detail).toContain("↵\n");
    expect(typedDesc.detail).toContain("Seconda riga con Invio");
    expect(typedDesc.unshowable).toBeUndefined();

    // Long shell command (> 800 chars) is shown completely without trailing ellipsis.
    const tailMarker = "echo FINAL_SHELL_TAIL_MARKER";
    const longCommand = `${"echo padding-segment && ".repeat(45)}${tailMarker}`;
    expect(longCommand.length).toBeGreaterThan(800);
    const longShell = describeFreefallAction("shell", { command: longCommand });
    expect(longShell.detail).toBe(longCommand);
    expect(longShell.detail).toContain(tailMarker);
    expect(longShell.detailFormat).toBe("code");

    // write_file includes full path and complete file content.
    expect(
      describeFreefallAction("write_file", {
        path: "notes/todo.txt",
        content: "riga 1\nriga 2 completa",
      }),
    ).toEqual({
      title: "Salva il file todo.txt",
      detail: "Percorso: notes/todo.txt\n\nriga 1\nriga 2 completa",
      detailFormat: "code",
    });

    // render_plot includes path and full spec JSON.
    const plot = describeFreefallAction("render_plot", {
      path: "reports/sales.png",
      spec: { mark: "bar", data: [{ month: "Gen", total: 10 }] },
    });
    expect(plot.title).toBe("Salva il grafico sales.png");
    expect(plot.detail).toContain("Percorso: reports/sales.png");
    expect(plot.detail).toContain('"month": "Gen"');

    // schedule_create command watch shows frequency, full command, and prompt (object or JSON text).
    const watchDesc = describeFreefallAction("schedule_create", {
      name: "Controllo disco",
      prompt: "Avvisa se lo spazio cala",
      watch: { kind: "command", command: "df -h / && ls -la", everyMinutes: 30 },
    });
    expect(watchDesc.title).toBe("Programma il comando automatico: df -h / && ls -la");
    expect(watchDesc.detail).toContain("Routine: Controllo disco");
    expect(watchDesc.detail).toContain("Frequenza: ogni 30 minuti");
    expect(watchDesc.detail).toContain("df -h / && ls -la");
    expect(watchDesc.detail).toContain("Avvisa se lo spazio cala");
    expect(
      describeFreefallAction("schedule_create", {
        name: "Controllo disco",
        prompt: "Avvisa se lo spazio cala",
        watch: JSON.stringify({ kind: "command", command: "df -h / && ls -la", everyMinutes: 30 }),
      }),
    ).toEqual(watchDesc);

    // Bidirectional overrides and zero-width characters are escaped visibly.
    const bidiShell = describeFreefallAction("shell", {
      command: "echo ok\u202E && rm -rf /tmp/test\u200B",
    });
    expect(bidiShell.title).toContain("[U+202E]");
    expect(bidiShell.detail).toContain("[U+202E]");
    expect(bidiShell.detail).toContain("[U+200B]");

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
    ).toEqual({
      title: "Apri example.com in Chromium",
      detail: "https://example.com",
      detailFormat: "text",
    });
    expect(describeFreefallAction("shell", { command: "ls -la", cwd: "docs" })).toEqual({
      title: "Esegui il comando: ls -la",
      detail: "cd docs\nls -la",
      detailFormat: "code",
    });
  });

  it("marks actions exceeding the full-disclosure limit as unshowable instead of truncating", () => {
    const hugeCommand = "a".repeat(SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS + 500);
    const shellResult = describeFreefallAction("shell", { command: hugeCommand });
    expect(shellResult.unshowable).toBe(true);
    expect(shellResult.detail).toBeUndefined();

    const hugeFile = describeFreefallAction("write_file", {
      path: "big.txt",
      content: "b".repeat(SECONDFIRE_FREEFALL_MAX_DETAIL_CHARS + 500),
    });
    expect(hugeFile.unshowable).toBe(true);
    expect(hugeFile.detail).toBeUndefined();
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
