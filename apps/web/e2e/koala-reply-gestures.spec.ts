import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { samplePng, serveArtifacts } from "./helpers/sample-files";
import type { Point } from "./koala-reply-touch";
import { drag, longPress, tap, touchEnd, touchSession } from "./koala-reply-touch";

// Koala fork, rispondere a un messaggio dal telefono (22/11/2026): dragging a bubble replies,
// a long press opens the sheet from the bottom, and the bubble no longer starts a selection.
// Chrome emulating an iPhone, with touches sent through the browser's own input pipeline.
// KOALA_SHOTS_DIR saves the screens for review.

const SHOTS_DIR = process.env.KOALA_SHOTS_DIR;
const AGENT_TEXT = "È della Ferramenta Lucciola";
const USER_TEXT = "Grazie. La fattura in attesa di chi è?";
const LAST_TEXT = "Sì. Se vuoi le mando un promemoria";
const RICH_TEXT = "Riepilogo di novembre";
const LONG_TEXT = "Fine del controllo: tutto torna.";
const PHOTO_TEXT = "Ti mando la foto della ricevuta.";

async function shot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${SHOTS_DIR}/${name}.png` });
}

async function openFixture(page: Page, theme: "light" | "dark" = "light") {
  await page.emulateMedia({ colorScheme: theme });
  await serveArtifacts(page, { "png-1": samplePng(), "png-2": samplePng(160, 100) });
  await page.goto(`/e2e/fixtures/koala-reply-gestures.html?theme=${theme}`);
  await expect(page.getByText(AGENT_TEXT)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const root = (page: Page) => page.getByTestId("shell-root");
const rowOf = (page: Page, text: string) =>
  page.locator("[data-message-id]", { has: page.getByText(text) });
const sheet = (page: Page) => page.locator("[data-koala-message-sheet]");
const textSheet = (page: Page) => page.locator("[data-koala-message-text-sheet]");

/** In the middle of the chat, clear of the head and of the field. */
async function intoView(page: Page, locator: Locator) {
  await locator.evaluate((element) => element.scrollIntoView({ block: "center" }));
  await page.waitForTimeout(200);
}

/** The middle of a message's bubble, once it is in view. */
async function bubblePoint(page: Page, text: string): Promise<Point> {
  const bubble = rowOf(page, text).locator("[data-koala-bubble]").first();
  await intoView(page, bubble);
  const box = (await bubble.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function center(locator: Locator): Promise<Point> {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Writes on the page every row that a drag ever moved. */
async function watchSwipes(page: Page) {
  await page.evaluate(() => {
    const moved = new Set<string>();
    (window as unknown as { koalaMoved: Set<string> }).koalaMoved = moved;
    new MutationObserver((records) => {
      for (const record of records) {
        const row = record.target as HTMLElement;
        if (row.hasAttribute("data-koala-swipe")) moved.add(row.dataset.messageId ?? "?");
      }
    }).observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-koala-swipe"],
    });
  });
}
const movedRows = (page: Page) =>
  page.evaluate(() => [...(window as unknown as { koalaMoved: Set<string> }).koalaMoved]);

async function openSheet(page: Page, text: string) {
  const session = await touchSession(page);
  await longPress(page, session, await bubblePoint(page, text));
  await expect(sheet(page)).toBeVisible();
  // The sheet has finished rising: its rows are where a finger will find them.
  await page.waitForTimeout(450);
  return session;
}

const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 3 } as const;

test.describe("a phone, 393 wide", () => {
  test.use({ viewport: { width: 393, height: 852 }, ...phone });

  test("dragging a bubble past the threshold replies and focuses the field", async ({ page }) => {
    await openFixture(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);
    const row = rowOf(page, AGENT_TEXT);

    await drag(page, session, from, { x: from.x + 90, y: from.y + 4 }, { hold: true });
    await expect(row).toHaveAttribute("data-koala-swipe", "drag");
    await expect(row).toHaveAttribute("data-koala-swipe-armed", "");
    const frame = row.getByTestId("message-bubble-frame");
    const moved = await frame.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).translate),
    );
    expect(moved).toBeGreaterThan(40);
    expect(moved).toBeLessThan(90);
    const mark = row.locator("[data-koala-swipe-reply]");
    await expect(mark).toHaveCSS("opacity", "1");
    await shot(page, "dopo-393-chiaro-trascinamento");

    await touchEnd(session);
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
    await expect(page.locator('textarea[name="chat-message"]')).toBeFocused();
    // Back in its place, with nothing left on the row.
    await expect(row).not.toHaveAttribute("data-koala-swipe", /.*/, { timeout: 2000 });
    await expect(sheet(page)).toHaveCount(0);
  });

  test("a drag that stops before the threshold does nothing", async ({ page }) => {
    await openFixture(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, USER_TEXT);
    const row = rowOf(page, USER_TEXT);
    await drag(page, session, from, { x: from.x + 40, y: from.y }, { hold: true });
    await expect(row).toHaveAttribute("data-koala-swipe", "drag");
    await expect(row).not.toHaveAttribute("data-koala-swipe-armed", /.*/);
    await touchEnd(session);
    await expect(row).not.toHaveAttribute("data-koala-swipe", /.*/, { timeout: 2000 });
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
    await expect(page.locator('textarea[name="chat-message"]')).not.toBeFocused();
  });

  test("a drag past the threshold and back does nothing", async ({ page }) => {
    await openFixture(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);
    await drag(page, session, from, { x: from.x + 90, y: from.y }, { hold: true });
    await drag(page, session, { x: from.x + 90, y: from.y }, { x: from.x + 20, y: from.y });
    await page.waitForTimeout(500);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
  });

  test("scrolling the chat never moves a bubble, nor does a slanted drag", async ({ page }) => {
    await openFixture(page);
    await watchSwipes(page);
    const session = await touchSession(page);
    const scroller = page.locator("[data-koala-transcript-scroll]");
    const from = await bubblePoint(page, AGENT_TEXT);
    const before = await scroller.evaluate((element) => element.scrollTop);
    await drag(page, session, from, { x: from.x + 6, y: from.y - 220 }, { steps: 14 });
    await page.waitForTimeout(400);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(before + 60);
    await drag(page, session, from, { x: from.x + 6, y: from.y + 220 }, { steps: 14 });
    await page.waitForTimeout(400);
    // Slanted: more sideways than a scroll, not clearly sideways.
    const again = await bubblePoint(page, AGENT_TEXT);
    await drag(page, session, again, { x: again.x + 70, y: again.y + 60 }, { steps: 10 });
    await page.waitForTimeout(500);
    expect(await movedRows(page)).toEqual([]);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
    await expect(sheet(page)).toHaveCount(0);
  });

  test("the left edge still opens the sidebar, and a bubble's drag does not", async ({ page }) => {
    await openFixture(page);
    await watchSwipes(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);

    // On the bubble, away from the edge: the bubble moves, the sidebar stays shut.
    await drag(page, session, from, { x: from.x + 90, y: from.y });
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
    await expect(root(page)).toHaveAttribute("data-sidebar", "closed");

    // From the edge strip, at the bubble's height: the sidebar opens, no bubble moves.
    await page.evaluate(() => {
      (window as unknown as { koalaMoved: Set<string> }).koalaMoved.clear();
    });
    await drag(page, session, { x: 14, y: from.y }, { x: 120, y: from.y + 4 });
    await expect(root(page)).toHaveAttribute("data-sidebar", "open");
    expect(await movedRows(page)).toEqual([]);
  });

  test("a table and a block of code keep their sideways scroll", async ({ page }) => {
    await openFixture(page);
    await watchSwipes(page);
    const session = await touchSession(page);
    for (const selector of [".rk-table-scroll", "pre"]) {
      const scroller = page.locator(`[data-koala-bubble] ${selector}`).first();
      await intoView(page, scroller);
      const box = (await scroller.boundingBox())!;
      const y = box.y + box.height / 2;
      // Clear of the «copy» key that floats on the block's corner.
      await drag(
        page,
        session,
        { x: box.x + box.width - 90, y },
        { x: box.x + 20, y },
        { steps: 12 },
      );
      await page.waitForTimeout(400);
      const scrolled = await scroller.evaluate((element) => {
        const inner = [element, ...element.querySelectorAll("*")].find(
          (candidate) => candidate.scrollLeft > 0,
        );
        return inner?.scrollLeft ?? 0;
      });
      expect(scrolled, `${selector} scrolls sideways`).toBeGreaterThan(40);
      // Back to the right: it scrolls back, and replies to nothing.
      await drag(
        page,
        session,
        { x: box.x + 60, y },
        { x: box.x + box.width - 20, y },
        { steps: 12 },
      );
      await page.waitForTimeout(400);
    }
    expect(await movedRows(page)).toEqual([]);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
  });

  test("a long press opens the sheet with no selection, and the message stays in view", async ({
    page,
  }) => {
    await openFixture(page);
    await openSheet(page, LAST_TEXT);
    const dialog = page.getByRole("dialog");
    await expect(dialog).toHaveAccessibleName(/Azioni sul messaggio, Lia/);
    expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
    // The bar of three icons does not come back under the bubble.
    const row = rowOf(page, LAST_TEXT);
    await expect(row.getByTestId("message-hover-rail")).toHaveCSS("opacity", "0");

    // The pressed message ends above the sheet.
    const sheetBox = (await sheet(page).boundingBox())!;
    const rowBox = (await row.boundingBox())!;
    expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(sheetBox.y + 1);
    expect(rowBox.y).toBeGreaterThanOrEqual(0);
    // As tall as what it holds, not the whole screen.
    expect(sheetBox.height).toBeLessThan(852 * 0.62);
    await shot(page, "dopo-393-chiaro-foglio");

    // A touch on the ground behind it closes it, and the chat goes back.
    const session = await touchSession(page);
    await tap(page, session, { x: 196, y: 120 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
  });

  test("nothing in the chat changes while the sheet is open: it stays drawn behind the veil", async ({
    page,
  }) => {
    // Ritocco D: on the owner's iPhone the chat behind the sheet was not drawn. The chat is
    // touched by nothing but its own scroll, and the ground is the one of the other sheets.
    await openFixture(page);
    const chat = page.locator("[data-koala-transcript-scroll]");
    const drawn = () =>
      chat.evaluate((element) => {
        const read = (node: Element) => {
          const style = getComputedStyle(node);
          return [style.opacity, style.transform, style.translate, style.filter, style.visibility];
        };
        const around = getComputedStyle(element.parentElement!);
        return {
          chat: read(element),
          rows: [...new Set([...element.children].map((child) => read(child).join(" ")))],
          around: [around.overflow, around.opacity, around.transform, around.filter],
          attributes: element.getAttributeNames().filter((name) => name.startsWith("data-koala-l")),
        };
      });
    const atRest = await drawn();
    const session = await openSheet(page, LAST_TEXT);
    expect(await drawn()).toEqual(atRest);
    expect(atRest.rows).toEqual(["1 none none none visible"]);

    // The ground behind it: the shared sheets' own veil, the one «Seleziona testo» has.
    const veil = () =>
      page.locator('[data-slot="sheet-overlay"]').evaluate((element) => {
        const style = getComputedStyle(element);
        return [style.backgroundColor, style.opacity, style.display, style.visibility];
      });
    const commandsVeil = await veil();
    expect(commandsVeil[1]).toBe("1");
    expect(commandsVeil[0]).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    // A message above the pressed one is still there to read, behind the veil.
    const other = rowOf(page, "E il Panificio Immaginario?");
    await expect(other).toBeInViewport();
    await expect(other).toHaveCSS("opacity", "1");

    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Seleziona testo" })),
    );
    await expect(textSheet(page)).toBeVisible();
    await page.waitForTimeout(450);
    expect(await veil()).toEqual(commandsVeil);
  });

  test("the bubble no longer starts the system's selection or a link's preview", async ({
    page,
  }) => {
    await openFixture(page);
    const frame = rowOf(page, AGENT_TEXT).getByTestId("message-bubble-frame");
    await expect(frame).toHaveCSS("user-select", "none");
    // A reply that is still arriving has no commands, and keeps its selection.
    await expect(page.locator('textarea[name="chat-message"]')).not.toHaveCSS(
      "user-select",
      "none",
    );
  });

  test("a link in a message still answers a tap, and a long press on it opens the sheet", async ({
    page,
  }) => {
    await openFixture(page);
    const link = page.getByRole("link", { name: /example\.com/ });
    await intoView(page, link);
    const session = await touchSession(page);
    // A link to another site asks before it opens, as on a wide screen.
    await tap(page, session, await center(link));
    const ask = page.getByRole("alertdialog");
    await expect(ask).toContainText("example.com");
    await ask.getByRole("button", { name: /Annulla|Cancel/ }).click();
    await expect(ask).toHaveCount(0);

    await longPress(page, session, await center(link));
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("a press that turns into a drag opens nothing, and a drag after a press is ignored", async ({
    page,
  }) => {
    await openFixture(page);
    await watchSwipes(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);
    // The finger moves at once, then rests longer than a long press.
    await drag(page, session, from, { x: from.x + 30, y: from.y }, { hold: true, steps: 4 });
    await page.waitForTimeout(700);
    await expect(sheet(page)).toHaveCount(0);
    await touchEnd(session);

    // The finger rests, the sheet opens, then the finger slides: no bubble follows it.
    await page.evaluate(() => {
      (window as unknown as { koalaMoved: Set<string> }).koalaMoved.clear();
    });
    await drag(page, session, from, from, { hold: true, steps: 1 });
    await page.waitForTimeout(650);
    await expect(sheet(page)).toBeVisible();
    await drag(page, session, from, { x: from.x + 100, y: from.y }, { steps: 6 });
    await page.waitForTimeout(300);
    expect(await movedRows(page)).toEqual([]);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);
  });

  test("the sheet: six reactions of 44, the one given chosen, rows on one line", async ({
    page,
  }) => {
    await openFixture(page);
    await openSheet(page, AGENT_TEXT);
    const reactions = sheet(page).getByRole("group", { name: "Reazioni" }).getByRole("button");
    await expect(reactions).toHaveCount(6);
    for (const key of await reactions.all()) {
      const box = (await key.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    await expect(sheet(page).getByRole("button", { name: "👍" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(sheet(page).getByRole("button", { name: "❤️" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const rows = sheet(page).locator("[data-koala-card-row]");
    await expect(rows).toHaveText([
      "Rispondi",
      "Segna come non letto",
      "Copia",
      "Seleziona testo",
      "Correggi e ricorda",
    ]);
    for (const row of await rows.all()) {
      const box = (await row.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeLessThan(60);
    }
    await expect(sheet(page).getByText("Copia ID richiesta")).toHaveCount(0);
    await expect(sheet(page).getByText("Segnala")).toHaveCount(0);
  });

  test("a person's own message has no «Correggi e ricorda»", async ({ page }) => {
    await openFixture(page);
    await openSheet(page, USER_TEXT);
    await expect(sheet(page).locator("[data-koala-card-row]")).toHaveText([
      "Rispondi",
      "Segna come non letto",
      "Copia",
      "Seleziona testo",
    ]);
  });

  test("«Rispondi» in the sheet replies and focuses the field", async ({ page }) => {
    await openFixture(page);
    const session = await openSheet(page, AGENT_TEXT);
    await tap(page, session, await center(sheet(page).getByRole("button", { name: "Rispondi" })));
    await expect(sheet(page)).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
    await expect(page.locator('textarea[name="chat-message"]')).toBeFocused();
  });

  test("«Segna come non letto» and «Correggi e ricorda» do what the menu does", async ({
    page,
  }) => {
    await openFixture(page);
    let session = await openSheet(page, AGENT_TEXT);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Segna come non letto" })),
    );
    await expect(sheet(page)).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-marked-unread", "message-5");

    session = await openSheet(page, AGENT_TEXT);
    // Already marked: the entry is gone, as in the menu.
    await expect(sheet(page).getByRole("button", { name: "Segna come non letto" })).toHaveCount(0);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Correggi e ricorda" })),
    );
    await expect(sheet(page)).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-corrected", "message-5");
  });

  test("a reaction is given from the sheet, and one already given is not sent twice", async ({
    page,
  }) => {
    await openFixture(page);
    const row = rowOf(page, AGENT_TEXT);
    const reactions = row.getByTestId("message-reactions");
    let session = await openSheet(page, AGENT_TEXT);
    await tap(page, session, await center(sheet(page).getByRole("button", { name: "🎉" })));
    await expect(sheet(page)).toHaveCount(0);
    await expect(reactions).toHaveText("👍🎉");

    // Given: it shows chosen, and a second tap closes the sheet without adding another.
    session = await openSheet(page, AGENT_TEXT);
    await expect(sheet(page).getByRole("button", { name: "🎉" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await tap(page, session, await center(sheet(page).getByRole("button", { name: "🎉" })));
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(300);
    await expect(reactions).toHaveText("👍🎉");
  });

  test("«Copia» copies the message and says so", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openFixture(page);
    const session = await openSheet(page, AGENT_TEXT);
    await tap(page, session, await center(sheet(page).getByRole("button", { name: "Copia" })));
    await expect(sheet(page).getByRole("button", { name: "Copiato" })).toBeVisible();
    await expect(sheet(page)).toHaveCount(0, { timeout: 3000 });
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      "È della Ferramenta Lucciola: 1.240 euro, scadenza 30 novembre.",
    );
    // The bar under the bubble does not come back to say it.
    await expect(rowOf(page, AGENT_TEXT).getByTestId("message-hover-rail")).toHaveCSS(
      "opacity",
      "0",
    );
  });

  test("«Seleziona testo» shows the text to select, and replies quoting the part selected", async ({
    page,
  }) => {
    await openFixture(page);
    const session = await openSheet(page, AGENT_TEXT);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Seleziona testo" })),
    );
    await expect(textSheet(page)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    await page.waitForTimeout(450);
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Seleziona testo");
    const body = textSheet(page).locator("[data-koala-message-text]");
    await expect(body).toHaveText("È della Ferramenta Lucciola: 1.240 euro, scadenza 30 novembre.");
    await expect(body).toHaveCSS("user-select", "text");
    const quote = textSheet(page).getByRole("button", { name: "Rispondi citando" });
    await expect(quote).toBeDisabled();
    await shot(page, "dopo-393-chiaro-seleziona-testo");

    // A part of the text, selected as the system's handles would.
    await body.evaluate((element) => {
      const node = element.querySelector("p")!.firstChild!;
      const range = document.createRange();
      range.setStart(node, 8);
      range.setEnd(node, 27);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await expect(quote).toBeEnabled();
    await shot(page, "dopo-393-chiaro-seleziona-testo-scelto");
    await tap(page, session, await center(quote));
    await expect(textSheet(page)).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
    await expect(root(page)).toHaveAttribute("data-reply-quote", "Ferramenta Lucciola");
    await expect(page.locator('textarea[name="chat-message"]')).toBeFocused();
  });

  test("the sheet closes when dragged down, and stays when the drag is short", async ({ page }) => {
    await openFixture(page);
    const session = await openSheet(page, AGENT_TEXT);
    const box = (await sheet(page).boundingBox())!;
    const handle = { x: box.x + box.width / 2, y: box.y + 12 };
    await drag(page, session, handle, { x: handle.x, y: handle.y + 30 });
    await page.waitForTimeout(450);
    await expect(sheet(page)).toBeVisible();
    // From a row, as from the handle: a finger that moves is not a tap.
    const row = await center(sheet(page).getByRole("button", { name: "Rispondi" }));
    await drag(page, session, row, { x: row.x, y: row.y + 140 });
    await expect(sheet(page)).toHaveCount(0);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);

    // And with Esc, for a keyboard paired with the phone.
    await openSheet(page, AGENT_TEXT);
    await page.keyboard.press("Escape");
    await expect(sheet(page)).toHaveCount(0);
  });

  test("the keyboard still reaches the commands under the bubble", async ({ page }) => {
    await openFixture(page);
    const row = rowOf(page, AGENT_TEXT);
    const rail = row.getByTestId("message-hover-rail");
    await expect(rail).toHaveCSS("opacity", "0");
    await page.locator('textarea[name="chat-message"]').focus();
    await row.getByRole("button", { name: "Rispondi" }).focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(row.getByRole("button", { name: "Rispondi" })).toBeFocused();
    await expect(rail).toHaveCSS("opacity", "1");
    await page.keyboard.press("Enter");
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
  });

  test("with «riduci movimento» the drag still replies and nothing springs", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openFixture(page);
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);
    const row = rowOf(page, AGENT_TEXT);
    await drag(page, session, from, { x: from.x + 90, y: from.y });
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-5");
    await expect(row.getByTestId("message-bubble-frame")).toHaveCSS("transition-duration", "0s");
  });
});

for (const view of [
  { width: 320, height: 568, theme: "light" },
  { width: 393, height: 852, theme: "dark" },
  { width: 430, height: 932, theme: "light" },
] as const) {
  test.describe(`a phone, ${view.width} wide, ${view.theme}`, () => {
    test.use({ viewport: { width: view.width, height: view.height }, ...phone });
    const name = `dopo-${view.width}-${view.theme === "light" ? "chiaro" : "scuro"}`;

    test("the sheet fits: nothing wraps, nothing leaves the screen", async ({ page }) => {
      await openFixture(page, view.theme);
      const session = await touchSession(page);
      const from = await bubblePoint(page, AGENT_TEXT);
      await drag(page, session, from, { x: from.x + 90, y: from.y }, { hold: true });
      await shot(page, `${name}-trascinamento`);
      await drag(page, session, { x: from.x + 90, y: from.y }, { x: from.x + 10, y: from.y });
      await page.waitForTimeout(500);

      await openSheet(page, AGENT_TEXT);
      const box = (await sheet(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(view.width);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(view.height + 1);
      for (const part of await sheet(page)
        .locator("[data-koala-card-row], [data-koala-message-reactions] > button")
        .all()) {
        const inner = (await part.boundingBox())!;
        expect(inner.x).toBeGreaterThanOrEqual(0);
        expect(inner.x + inner.width).toBeLessThanOrEqual(view.width);
      }
      for (const label of await sheet(page).locator("[data-koala-card-row-label]").all()) {
        const lines = await label.evaluate((element) => {
          const style = getComputedStyle(element);
          return {
            height: element.getBoundingClientRect().height,
            line: Number.parseFloat(style.lineHeight),
            cut: element.scrollWidth > element.clientWidth,
          };
        });
        expect(lines.height).toBeLessThanOrEqual(lines.line + 1);
        expect(lines.cut, "no label is cut").toBe(false);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        view.width,
      );
      // The pressed message is still in view above the sheet.
      const rowBox = (await rowOf(page, AGENT_TEXT).boundingBox())!;
      expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(box.y + 1);
      await shot(page, `${name}-foglio`);

      await tap(
        page,
        session,
        await center(sheet(page).getByRole("button", { name: "Seleziona testo" })),
      );
      await expect(textSheet(page)).toBeVisible();
      const textBox = (await textSheet(page).boundingBox())!;
      expect(textBox.x + textBox.width).toBeLessThanOrEqual(view.width);
      expect(textBox.y).toBeGreaterThanOrEqual(0);
      await shot(page, `${name}-seleziona-testo`);
    });
  });
}

/** The pressed message ends above the sheet, with the air between them, and no lower. */
async function expectAboveSheet(page: Page, row: Locator, { whole = true } = {}) {
  await expect
    .poll(
      async () => {
        const sheetBox = (await sheet(page).boundingBox())!;
        const rowBox = (await row.boundingBox())!;
        return Math.round(sheetBox.y - (rowBox.y + rowBox.height));
      },
      { timeout: 3000 },
    )
    .toBeGreaterThanOrEqual(0);
  const sheetBox = (await sheet(page).boundingBox())!;
  const rowBox = (await row.boundingBox())!;
  // Near the sheet: its end is what shows. (A message that already ended a little above the
  // sheet is left where it was.)
  expect(sheetBox.y - (rowBox.y + rowBox.height)).toBeLessThanOrEqual(80);
  if (whole) expect(rowBox.y).toBeGreaterThanOrEqual(0);
}

for (const view of [
  { width: 393, height: 852, theme: "light" },
  { width: 393, height: 852, theme: "dark" },
  { width: 320, height: 568, theme: "light" },
  { width: 320, height: 568, theme: "dark" },
] as const) {
  test.describe(`the pressed message above the sheet, ${view.width} ${view.theme}`, () => {
    test.use({ viewport: { width: view.width, height: view.height }, ...phone });
    const name = `ritocchi-${view.width}-${view.theme === "light" ? "chiaro" : "scuro"}`;

    test("the last message of the chat", async ({ page }) => {
      await openFixture(page, view.theme);
      await openSheet(page, LAST_TEXT);
      await expectAboveSheet(page, rowOf(page, LAST_TEXT));
      await shot(page, `${name}-ultimo`);
    });

    test("a message in the middle, low on the screen", async ({ page }) => {
      await openFixture(page, view.theme);
      const row = rowOf(page, AGENT_TEXT);
      await row.evaluate((element) => element.scrollIntoView({ block: "end" }));
      await page.waitForTimeout(250);
      const bubble = row.locator("[data-koala-bubble]").first();
      const session = await touchSession(page);
      // Near the bubble's start: «vai all'ultimo» floats over the middle of the chat's end.
      const box = (await bubble.boundingBox())!;
      await longPress(page, session, { x: box.x + 44, y: box.y + box.height / 2 });
      await expect(sheet(page)).toBeVisible();
      await expectAboveSheet(page, row);
      await shot(page, `${name}-a-meta`);
    });

    test("a message taller than the room left: its end shows", async ({ page }) => {
      await openFixture(page, view.theme);
      const row = rowOf(page, LONG_TEXT);
      const last = row.getByText(LONG_TEXT);
      await last.evaluate((element) => element.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(250);
      const session = await touchSession(page);
      await longPress(page, session, await center(last));
      await expect(sheet(page)).toBeVisible();
      await expectAboveSheet(page, row, { whole: false });
      // Its last line is in view above the sheet; its beginning is what leaves.
      const sheetBox = (await sheet(page).boundingBox())!;
      const lastBox = (await last.boundingBox())!;
      expect(lastBox.y).toBeGreaterThan(0);
      expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(sheetBox.y);
      await shot(page, `${name}-lungo`);
    });

    test("with the field in use: it gets shorter when the sheet takes the focus", async ({
      page,
    }) => {
      await openFixture(page, view.theme);
      // The cause found on the server: the room was measured once, with the field still tall.
      await page.locator('textarea[name="chat-message"]').focus();
      await expect(page.getByTestId("fixture-composer-tools")).toBeVisible();
      await openSheet(page, LAST_TEXT);
      await expect(page.getByTestId("fixture-composer-tools")).toBeHidden();
      await expectAboveSheet(page, rowOf(page, LAST_TEXT));
      await shot(page, `${name}-campo-in-uso`);

      // The sheet closes, the focus goes back to the field and the field grows again: a chat
      // that was at its end is still following its end, so the last message is not left under
      // the field. (Found on the server: the way back had looked like a scroll away.)
      const session = await touchSession(page);
      await tap(page, session, { x: view.width / 2, y: 40 });
      await expect(sheet(page)).toHaveCount(0);
      await expect(page.getByTestId("fixture-composer-tools")).toBeVisible();
      await page.waitForTimeout(700);
      const chat = page.locator("[data-koala-transcript-scroll]");
      expect(
        await chat.evaluate(
          (element) => element.scrollHeight - element.clientHeight - element.scrollTop,
        ),
      ).toBeLessThanOrEqual(1);
      expect(await chat.evaluate((element) => element.style.paddingBottom)).toBe("");
    });

    test("with the «NUOVO» line arriving after the sheet", async ({ page }) => {
      await openFixture(page, view.theme);
      await openSheet(page, LAST_TEXT);
      const row = rowOf(page, LAST_TEXT);
      const before = (await row.boundingBox())!;
      await page.evaluate(() => {
        (
          window as unknown as { koalaFixture: { unreadAfter: (seq: number) => void } }
        ).koalaFixture.unreadAfter(17);
      });
      await expect(page.getByText("Nuovo", { exact: true })).toBeVisible();
      await page.waitForTimeout(600);
      await expectAboveSheet(page, row);
      // The line took room above the message; the message did not go down with it.
      expect(Math.abs((await row.boundingBox())!.y - before.y)).toBeLessThanOrEqual(2);
      await shot(page, `${name}-nuovo-in-ritardo`);
    });

    test("the chat is back in its place when the sheet closes, also after «Segna come non letto»", async ({
      page,
    }) => {
      await openFixture(page, view.theme);
      const chat = page.locator("[data-koala-transcript-scroll]");
      const row = rowOf(page, LAST_TEXT);
      await intoView(page, row);
      const state = () =>
        chat.evaluate((element) => ({
          top: Math.round(element.scrollTop),
          room: getComputedStyle(element).paddingBottom,
          own: element.style.paddingBottom,
        }));
      const rest = await state();
      let session = await openSheet(page, LAST_TEXT);
      // The last message had nothing under it: the chat scrolled into room lent for the sheet.
      expect((await state()).top).toBeGreaterThan(rest.top);
      await tap(page, session, { x: view.width / 2, y: 40 });
      await expect(sheet(page)).toHaveCount(0);
      await expect.poll(state, { timeout: 3000 }).toEqual(rest);

      // A command that draws the chat again while the sheet leaves must not leave it scrolled.
      session = await openSheet(page, LAST_TEXT);
      await tap(
        page,
        session,
        await center(sheet(page).getByRole("button", { name: "Segna come non letto" })),
      );
      await expect(sheet(page)).toHaveCount(0);
      await page.waitForTimeout(700);
      const after = await state();
      expect(after.room).toBe(rest.room);
      expect(after.own).toBe(rest.own);
      // The «NUOVO» line of the mark took room above the message: the chat is still at its end.
      expect(
        await chat.evaluate(
          (element) => element.scrollHeight - element.clientHeight - element.scrollTop,
        ),
      ).toBeLessThanOrEqual(1);
    });
  });
}

test.describe("«Seleziona testo» draws the text as the bubble does", () => {
  test.use({ viewport: { width: 393, height: 852 }, ...phone });

  async function openText(page: Page, text: string) {
    const session = await openSheet(page, text);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Seleziona testo" })),
    );
    await expect(textSheet(page)).toBeVisible();
    await page.waitForTimeout(450);
    return session;
  }

  test("bold, a list and a table, with no asterisks or bars, all of it selectable", async ({
    page,
  }) => {
    await openFixture(page);
    const session = await openText(page, RICH_TEXT);
    const body = textSheet(page).locator("[data-koala-message-text]");
    await expect(body.locator("strong").first()).toHaveText("Riepilogo di novembre");
    await expect(body.locator("li")).toHaveCount(3);
    await expect(body.locator("table")).toHaveCount(1);
    await expect(body.locator("td:not([data-koala-table-gutter])").first()).toHaveText(
      "Ferramenta Lucciola",
    );
    // The row numbers the bubble does not draw are not drawn here either.
    await expect(body.locator("[data-koala-table-gutter]").first()).toBeHidden();
    const drawn = await body.innerText();
    expect(drawn).not.toMatch(/\*\*|\| ---|^\s*- /m);
    expect(drawn).toContain("Fatture emesse: 3");

    // Nothing with text in it refuses the selection, and the bubble's keys are not drawn.
    const refusing = await body.evaluate((element) =>
      [...element.querySelectorAll<HTMLElement>("*")]
        .filter(
          (node) =>
            node.getClientRects().length > 0 &&
            (node.textContent ?? "").trim() !== "" &&
            getComputedStyle(node).userSelect === "none",
        )
        .map((node) => node.tagName),
    );
    expect(refusing).toEqual([]);
    await expect(body.locator("[data-koala-table-tools]")).toBeHidden();
    await expect(
      body.getByRole("button", { name: /Copy rows|Download CSV|Expand table/ }),
    ).toHaveCount(0);
    await shot(page, "ritocchi-393-chiaro-seleziona-testo-disegnato");

    // From the bold title to the second point of the list: plain text comes out.
    await body.evaluate((element) => {
      const range = document.createRange();
      range.setStart(element.querySelector("strong")!.firstChild!, 0);
      const second = element.querySelectorAll("li")[1]!;
      range.setEnd(second.lastChild!, second.lastChild!.textContent!.length);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
    });
    const quote = textSheet(page).getByRole("button", { name: "Rispondi citando" });
    await expect(quote).toBeEnabled();
    await shot(page, "ritocchi-393-chiaro-seleziona-testo-disegnato-scelto");
    await tap(page, session, await center(quote));
    await expect(textSheet(page)).toHaveCount(0);
    const quoted = await root(page).getAttribute("data-reply-quote");
    expect(quoted).toContain("Riepilogo di novembre");
    expect(quoted).toContain("Fatture emesse: 3");
    expect(quoted).toContain("Pagate: 2");
    expect(quoted).not.toMatch(/\*|In attesa/);
    await expect(page.locator('textarea[name="chat-message"]')).toBeFocused();
  });

  test("a block of code without its «copy» key, and a person's own words as written", async ({
    page,
  }) => {
    await openFixture(page);
    let session = await openText(page, "Con questo:");
    let body = textSheet(page).locator("[data-koala-message-text]");
    await expect(body.locator("pre")).toContainText("koala fatture esporta");
    await expect(body.locator(".rk-chat-markdown-copy")).toBeHidden();
    await expect(body).not.toContainText("```");
    await page.keyboard.press("Escape");
    await expect(textSheet(page)).toHaveCount(0);

    session = await openText(page, USER_TEXT);
    body = textSheet(page).locator("[data-koala-message-text]");
    await expect(body).toHaveText(USER_TEXT);
    await expect(body).toHaveCSS("user-select", "text");
    await tap(page, session, { x: 196, y: 60 });
  });

  for (const view of [
    { width: 320, height: 568, theme: "light" },
    { width: 393, height: 852, theme: "dark" },
  ] as const) {
    test.describe(`${view.width} ${view.theme}`, () => {
      test.use({ viewport: { width: view.width, height: view.height }, ...phone });
      test("fits the screen, the table scrolls inside it", async ({ page }) => {
        await openFixture(page, view.theme);
        await openText(page, RICH_TEXT);
        const box = (await textSheet(page).boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(view.width);
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
          view.width,
        );
        await shot(
          page,
          `ritocchi-${view.width}-${view.theme === "light" ? "chiaro" : "scuro"}-seleziona-testo-disegnato`,
        );
      });
    });
  }
});

test.describe("«Salva immagine»", () => {
  test.use({ viewport: { width: 393, height: 852 }, ...phone });

  /** The system's share sheet, standing in: it writes down what it was given. */
  async function withShare(page: Page) {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "canShare", {
        configurable: true,
        value: (data: ShareData) => Boolean(data.files?.length),
      });
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data: ShareData) => {
          const file = data.files![0]!;
          (window as unknown as { koalaShared: unknown }).koalaShared = {
            name: file.name,
            type: file.type,
            size: file.size,
          };
        },
      });
    });
  }
  const shared = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { koalaShared?: { name: string; type: string; size: number } })
          .koalaShared ?? null,
    );
  const picture = (page: Page, text?: string) =>
    (text ? rowOf(page, text) : page.locator('[data-message-id="message-12"]')).locator(
      "[data-koala-image-artifact] img",
    );

  test("a tap on a picture still opens it large, with no way to save it there", async ({
    page,
  }) => {
    await openFixture(page);
    const image = picture(page, PHOTO_TEXT);
    await intoView(page, image);
    const session = await touchSession(page);
    await tap(page, session, await center(image));
    const large = page.getByRole("dialog", { name: "ricevuta-lucciola.png" });
    await expect(large).toBeVisible();
    // Saving stays in the sheet. The gallery adds navigation, while its close action stays.
    await expect(large.getByRole("button", { name: /salva|scarica/i })).toHaveCount(0);
    await expect(
      large.getByRole("button", { name: "Chiudi anteprima dell'immagine" }),
    ).toBeVisible();
    await large.getByRole("button", { name: "Immagine successiva" }).click();
    const next = page.getByRole("dialog", { name: "grafico-novembre" });
    await expect(next).toBeVisible();
    await expect(next.getByRole("button", { name: /salva|scarica/i })).toHaveCount(0);
    await next.getByRole("button", { name: "Immagine precedente" }).click();
    await expect(large).toBeVisible();
    await large.getByRole("button", { name: "Chiudi anteprima dell'immagine" }).click();
    await expect(large).not.toBeVisible();
  });

  test("a long press on the picture of a message with text saves that picture", async ({
    page,
  }) => {
    await withShare(page);
    await openFixture(page);
    const image = picture(page, PHOTO_TEXT);
    await intoView(page, image);
    const session = await touchSession(page);
    await longPress(page, session, await center(image));
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(450);
    await expect(sheet(page).locator("[data-koala-card-row]")).toHaveText([
      "Rispondi",
      "Segna come non letto",
      "Copia",
      "Seleziona testo",
      "Salva immagine",
    ]);
    await shot(page, "ritocchi-393-chiaro-salva-immagine");
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Salva immagine" })),
    );
    await expect(sheet(page)).toHaveCount(0);
    await expect
      .poll(() => shared(page))
      .toMatchObject({
        name: "ricevuta-lucciola.png",
        type: "image/png",
      });
    expect((await shared(page))!.size).toBeGreaterThan(100);
  });

  test("a message that is only a picture: no «Copia», and the name gets its extension", async ({
    page,
  }) => {
    await withShare(page);
    await openFixture(page);
    const image = picture(page);
    await intoView(page, image);
    const session = await touchSession(page);
    await longPress(page, session, await center(image));
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(450);
    await expect(sheet(page).locator("[data-koala-card-row]")).toHaveText([
      "Rispondi",
      "Segna come non letto",
      "Salva immagine",
      "Correggi e ricorda",
    ]);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Salva immagine" })),
    );
    await expect.poll(() => shared(page)).toMatchObject({ name: "grafico-novembre.png" });
  });

  test("where the browser cannot share a file, the picture opens in a tab of its own", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", { configurable: true, value: undefined });
      Object.defineProperty(navigator, "canShare", { configurable: true, value: undefined });
      window.open = ((url?: string | URL) => {
        (window as unknown as { koalaOpened: string }).koalaOpened = String(url);
        return null;
      }) as typeof window.open;
    });
    await openFixture(page);
    const image = picture(page, PHOTO_TEXT);
    await intoView(page, image);
    const session = await touchSession(page);
    await longPress(page, session, await center(image));
    await expect(sheet(page)).toBeVisible();
    await page.waitForTimeout(450);
    await tap(
      page,
      session,
      await center(sheet(page).getByRole("button", { name: "Salva immagine" })),
    );
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { koalaOpened?: string }).koalaOpened))
      .toMatch(/^blob:/);
    expect(
      await page.evaluate(() => (window as unknown as { koalaOpened: string }).koalaOpened),
    ).toBe(await image.getAttribute("src"));
  });

  test("a message with no picture has no «Salva immagine», and a picture is dragged as the text is", async ({
    page,
  }) => {
    await openFixture(page);
    const session = await openSheet(page, AGENT_TEXT);
    await expect(sheet(page).getByRole("button", { name: "Salva immagine" })).toHaveCount(0);
    await tap(page, session, { x: 196, y: 60 });
    await expect(sheet(page)).toHaveCount(0);

    const image = picture(page, PHOTO_TEXT);
    await intoView(page, image);
    const from = await center(image);
    await drag(page, session, from, { x: from.x + 90, y: from.y });
    await expect(root(page)).toHaveAttribute("data-reply-to", "message-11");
  });
});

test.describe("scrolling the messages puts the keyboard away", () => {
  // Spazi con la tastiera aperta (22/11/2026), point 5. Chrome shows no keyboard: what is
  // proved here is the focus, which is what opens and closes it on a phone.
  test.use({ viewport: { width: 393, height: 852 }, ...phone });

  test("a finger that drags the messages up or down takes the focus from the field", async ({
    page,
  }) => {
    await openFixture(page);
    const field = page.locator('textarea[name="chat-message"]');
    await field.fill("Mezza frase già scritta");
    await field.focus();
    const session = await touchSession(page);
    const from = await bubblePoint(page, AGENT_TEXT);

    // A sideways drag short of a reply: the field keeps the focus. (A plain tap is left out:
    // what a tap on the page does to the focus is the browser's own, and Chrome's is not
    // Safari's.)
    await drag(page, session, from, { x: from.x + 30, y: from.y + 2 });
    await page.waitForTimeout(300);
    await expect(field).toBeFocused();

    // The chat that scrolls by itself (a new message) moves no finger.
    await page.locator("[data-koala-transcript-scroll]").evaluate((chat) => chat.scrollBy(0, -200));
    await page.waitForTimeout(300);
    await expect(field).toBeFocused();

    // A decided drag down the messages: the focus leaves, what was written stays.
    await drag(page, session, from, { x: from.x + 4, y: from.y + 120 }, { steps: 10 });
    await expect(field).not.toBeFocused();
    await expect(field).toHaveValue("Mezza frase già scritta");

    // A tap on the field brings it back.
    await tap(page, session, await center(field));
    await expect(field).toBeFocused();
    await drag(page, session, from, { x: from.x - 3, y: from.y - 140 }, { steps: 10 });
    await expect(field).not.toBeFocused();
  });

  test("selecting in the field, with the finger on the field, keeps the keyboard", async ({
    page,
  }) => {
    await openFixture(page);
    const field = page.locator('textarea[name="chat-message"]');
    await field.fill("Una frase da selezionare con il dito sul campo");
    await field.focus();
    const session = await touchSession(page);
    const box = (await field.boundingBox())!;
    await drag(
      page,
      session,
      { x: box.x + 30, y: box.y + box.height / 2 },
      { x: box.x + 34, y: box.y - 60 },
      { steps: 8 },
    );
    await expect(field).toBeFocused();
  });
});

test.describe("a wide screen with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("stays as it is: the rail beside the bubble, no sheet, no drag", async ({ page }) => {
    await openFixture(page);
    const row = rowOf(page, AGENT_TEXT);
    await expect(page.locator("[data-koala-swipe-reply]")).toHaveCount(0);
    await expect(row.getByTestId("message-bubble-frame")).not.toHaveCSS("user-select", "none");
    const rail = row.getByTestId("message-hover-rail");
    await expect(rail).toHaveCSS("opacity", "0");
    await row.hover();
    await expect(rail).toHaveCSS("opacity", "1");
    await expect(rail.getByRole("button")).toHaveCount(3);

    // A mouse that drags the bubble selects text, as before, and replies to nothing.
    const bubble = row.locator("[data-koala-bubble]");
    const box = (await bubble.boundingBox())!;
    await page.mouse.move(box.x + 24, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 180, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    expect(
      await page.evaluate(() => window.getSelection()?.toString().length ?? 0),
    ).toBeGreaterThan(3);
    await expect(row).not.toHaveAttribute("data-koala-swipe", /.*/);
    await expect(root(page)).not.toHaveAttribute("data-reply-to", /.*/);

    await rail.getByRole("button", { name: "Altro" }).click();
    await expect(page.getByRole("menuitem")).toHaveText([
      "Rispondi",
      "Segna come non letto",
      "Copia",
      "Correggi e ricorda",
    ]);
    await expect(page.locator("[data-koala-message-sheet]")).toHaveCount(0);
    await shot(page, "dopo-1280-chiaro-invariato");
  });
});
