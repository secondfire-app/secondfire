import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const css = () => read("./koala-phone.css");
/** The stylesheet without its comments. */
const rules = () => css().replace(/\/\*[\s\S]*?\*\//g, "");

// The sizes themselves are measured in a real browser (see the refinement report); this keeps the
// stylesheet attached, aimed at the shared controls and limited to phones through the nightly
// merges from the original.
it("loads the phone rules with the app's styles", () => {
  expect(read("./styles.css")).toContain('@import "./koala-phone.css";');
});

it("applies every rule on phones only: nothing reaches a screen wider than 767px", () => {
  const body = rules();
  const media = [...body.matchAll(/@media ([^{]+)\{/g)].map((match) => match[1]!.trim());
  expect(media.length).toBeGreaterThan(0);
  for (const condition of media) expect(condition).toContain("(max-width: 767px)");
  // No declaration lives outside a media block, in the layer or beside it.
  let depth = 0;
  let inMedia = 0;
  let outside = "";
  for (const part of body.split(/(@media [^{]+\{|\{|\})/)) {
    if (part.startsWith("@media")) {
      depth++;
      inMedia = depth;
    } else if (part === "{") depth++;
    else if (part === "}") {
      if (depth === inMedia) inMedia = 0;
      depth--;
    } else if (!inMedia) outside += part;
  }
  expect(outside.replace("@layer components", "").trim()).toBe("");
});

it("gives a finger-sized area to touch screens, and only to the controls it names", () => {
  const body = rules();
  // In the components layer a utility class on one control still wins.
  expect(body.trim()).toMatch(/^@layer components \{/);
  expect(body).toContain("@media (pointer: coarse) and (max-width: 767px)");
  expect(body.match(/44px/g)?.length).toBeGreaterThanOrEqual(3);
  for (const control of [
    ":where(button, a):where(.size-6, .size-7, .size-8, .size-9)",
    '[data-slot="dialog-close"]',
    '[data-slot="dropdown-menu-item"]',
    "[data-koala-touch]",
    "[data-koala-touch-rows]",
  ])
    expect(body, control).toContain(control);
  // Not every popover in the app: only the menu marked for it.
  expect(body).not.toContain('[data-slot="popover-content"]');
  // A wider area on a tab overflowed its strip and gave it a scroll bar.
  expect(body).not.toMatch(/\[data-slot="tabs-trigger"\],/);
});

const catalog = (locale: string) => read(`../../../packages/i18n/locales/${locale}/messages.po`);

/** The folders the catalog is extracted from (lingui.config.ts), tests left out. */
const EXTRACTED = [
  "../../../apps/web/src",
  "../../../packages/i18n/src",
  "../../../packages/adapters/src/models/model-provider-registry.ts",
  "../../../apps/mobile/app",
  "../../../apps/mobile/components",
  "../../../apps/mobile/lib",
];
let extracted: Array<{ file: string; text: string }> | undefined;
function extractedSources() {
  if (extracted) return extracted;
  const found: Array<{ file: string; text: string }> = [];
  const visit = (path: string) => {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) {
      if (/(?:^|\/)(?:node_modules|locales)$/.test(path)) return;
      for (const name of readdirSync(path)) visit(join(path, name));
    } else if (/\.(?:ts|tsx)$/.test(path) && !/\.test\./.test(path))
      found.push({ file: path, text: readFileSync(path, "utf8") });
  };
  for (const folder of EXTRACTED) visit(fileURLToPath(new URL(folder, import.meta.url)));
  extracted = found;
  return found;
}
/** The source files that still say a phrase: its longest stretch between two placeholders. */
function sourcesSaying(source: string) {
  const longest = source
    .split(/\{[^}]+\}/)
    .map((part) => part.trim())
    .sort((a, b) => b.length - a.length)[0]!;
  return extractedSources()
    .filter((item) => item.text.includes(longest))
    .map((item) => item.file);
}

it("says «Nessuna novità» in the bell's empty list, and keeps the runs' wording elsewhere", () => {
  const italian = catalog("it");
  // The same English words title an empty run history in the mobile app.
  expect(italian).toContain('msgid "No runs yet"\nmsgstr "Ancora nessuna esecuzione"');
  expect(italian).toContain(
    'msgctxt "Koala activity bell"\nmsgid "No runs yet"\nmsgstr "Nessuna novità"',
  );
  // Elsewhere the bell keeps the translation it had.
  const german = catalog("de");
  const plain = /\nmsgid "No runs yet"\nmsgstr "(.*)"/.exec(german)?.[1];
  expect(plain).toBeTruthy();
  expect(german).toContain(`msgctxt "Koala activity bell"\nmsgid "No runs yet"\nmsgstr "${plain}"`);
});

it("says «agente», not «bot», to the person reading Italian", () => {
  // Extraction marks retired billing copy obsolete; its retained translation must stay Italian too.
  const italian = catalog("it").replace(/^#~ /gm, "");
  const said = (source: string) =>
    new RegExp(
      `\\nmsgid ${JSON.stringify(source).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\nmsgstr "(.*)"`,
    ).exec(italian)?.[1] ?? "";
  // Koala fork (24/11/2026): the update of that morning removed some of these phrases from the
  // catalog altogether, obsolete entries included. A phrase the catalog no longer holds and no
  // source says is not shown to anyone: it is skipped. One that is still there must be translated.
  const held = (source: string) => italian.includes(`\nmsgid ${JSON.stringify(source)}\n`);
  for (const source of [
    "{memoryGb} GB of RAM and {usage}× the computer time of {0}. Time counts only while your bot uses its computer.",
    "A {times}× more powerful computer for your bot",
    "That isn't a Grok Bot export. Paste the Bot's whole reply.",
    "The reply looks cut off. Ask the Bot for the rest, then paste both.",
    "Which Bot?",
  ]) {
    if (!held(source)) {
      expect(sourcesSaying(source), source).toEqual([]);
      continue;
    }
    expect(said(source), source).not.toBe("");
    // «Bot Grok» is the name of the other product; a lower-case «bot» is our agent.
    expect(said(source), source).not.toMatch(/\bbot\b/);
  }
  expect(
    said(
      "The invitation links already sent stop working. Consultants who have already joined keep their access.",
    ),
  ).toContain("mantengono l’accesso");
});
