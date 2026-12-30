import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { RENDERER_MARK } from "@secondfire/secondfire-brand/bot-colors";
import {
  activeBotId,
  captureScreenshot,
  completeOnboarding,
  openUserSettings,
  rpc,
  signup,
} from "../helpers/helpers";

async function markBuild(page: Page) {
  // Only a Secondfire build has the two looks. It marks its page before the app starts.
  await page.addInitScript((mark) => {
    document.addEventListener(
      "readystatechange",
      () => {
        document.documentElement.dataset[mark] = "true";
      },
      { once: true },
    );
  }, RENDERER_MARK);
}

test("Home leads to the card that waits, and an unsent text outlives both changes of look", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signup(page, `new-look-${Date.now()}@secondfire.test`, "password12", "Robin Example");
  await completeOnboarding(page);
  const botId = activeBotId(page);
  const composer = page.getByRole("combobox", { name: /^Message/ });
  await composer.fill("write this to the destination crm as a note");
  await composer.press("Enter");
  await expect
    .poll(
      async () => {
        const { run } = await rpc<{ run?: { status: string } | null }>(page, "threads/get", {
          botId,
        });
        return run?.status ?? null;
      },
      { timeout: 30_000 },
    )
    .toBe("waiting_input");

  await markBuild(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  const unsent = "And tell me what is still missing";
  await composer.fill(unsent);
  const settings = await openUserSettings(page);
  await settings.getByTestId("new-look-switch").click();
  const bar = page.getByTestId("look-bar");
  await expect(bar).toBeVisible();
  await settings.getByRole("button", { name: "Close user settings" }).click();
  await expect(composer).toHaveValue(unsent);

  await bar.getByRole("link", { name: "Home", exact: true }).click();
  const home = page.getByTestId("look-home");
  await expect(home.getByText(/waits for you/)).toBeVisible();
  await expect(home.getByTestId("look-bot").getByRole("heading", { level: 2 })).toBeVisible();
  await captureScreenshot(page, testInfo, "new-look-home-light");
  await page.emulateMedia({ colorScheme: "dark" });
  await captureScreenshot(page, testInfo, "new-look-home-dark");
  // Home writes to the only bot in the box of its chat, so the same text goes on there.
  const box = home.getByRole("textbox");
  await expect(box).toHaveValue(unsent);
  const longer = `${unsent}, and by when`;
  await box.fill(longer);
  await home.getByRole("link", { name: "Read and decide", exact: true }).click();
  const cards = page.getByTestId("dashboard-page");
  const deny = cards.getByRole("button", { name: "Deny", exact: true });
  await deny.click();
  await expect(deny).toHaveCount(0);

  // «Chat» brings the list over the page. The chat opens from its row.
  await bar.getByRole("button", { name: "Chat", exact: true }).click();
  await page.getByTestId("look-chats").locator("[data-chat-row]").first().click();
  await expect(composer).toHaveValue(longer);
  // Opening and putting away the list leaves the unsent text alone.
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.getByTestId("look-chats")).toBeVisible();
  await captureScreenshot(page, testInfo, "new-look-chat-list");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("look-chats")).toHaveCount(0);
  await expect(composer).toHaveValue(longer);
  await bar.getByRole("button", { name: "Settings", exact: true }).click();
  await settings.getByTestId("new-look-switch").click();
  await expect(bar).toHaveCount(0);
  await settings.getByRole("button", { name: "Close user settings" }).click();
  await expect(composer).toHaveValue(longer);
});

for (const mode of ["over the page", "pinned"] as const) {
  test(`with the list ${mode}, two drafts, their files and the place in a chat outlive A, B, A`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signup(page, `chat-list-${Date.now()}@secondfire.test`, "password12", "Robin Example");
    await completeOnboarding(page);
    const first = activeBotId(page);
    const { id: second } = await rpc<{ id: string }>(page, "bots/create", {
      name: "Second",
      title: "",
      description: "",
      instructions: "",
      notes: "",
    });
    // A long message, so the chat has a history to go back up.
    const history = Array.from({ length: 80 }, (_, line) => `line ${line + 1}`).join("\n\n");
    await rpc(page, "threads/send", { botId: first, text: history, clientNonce: "history" });
    await expect
      .poll(
        async () =>
          (await rpc<{ run?: { status: string } | null }>(page, "threads/get", { botId: first }))
            .run?.status ?? "done",
        { timeout: 30_000 },
      )
      .not.toMatch(/running|queued/);

    await page.addInitScript((mark) => {
      document.addEventListener(
        "readystatechange",
        () => {
          document.documentElement.dataset[mark] = "true";
        },
        { once: true },
      );
    }, RENDERER_MARK);
    await page.reload({ waitUntil: "domcontentloaded" });
    const settings = await openUserSettings(page);
    await settings.getByTestId("new-look-switch").click();
    const bar = page.getByTestId("look-bar");
    await expect(bar).toBeVisible();
    await settings.getByRole("button", { name: "Close user settings" }).click();

    const list = page.getByTestId("look-chats");
    const composer = page.getByRole("combobox", { name: /^Message/ });
    const transcript = page.getByTestId("transcript");
    const chooseChat = async (id: string) => {
      if (!(await list.isVisible())) {
        await bar.getByRole("button", { name: "Chat", exact: true }).click();
      }
      await list.locator(`[data-chat-row="bot:${id}"]`).click();
      await expect(page).toHaveURL(new RegExp(`/app/${id}$`));
    };
    const attach = async (name: string) => {
      await page
        .locator('input[type="file"]')
        .setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(name) });
      await expect(page.getByText(name, { exact: true })).toBeVisible();
    };
    if (mode === "pinned") {
      await bar.getByRole("button", { name: "Chat", exact: true }).click();
      await list.getByRole("button", { name: "Keep the list open" }).click();
    }

    const scrollTop = () => transcript.evaluate((element) => element.scrollTop);
    const fromEnd = () =>
      transcript.evaluate(
        (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
      );
    await chooseChat(first);
    await expect(transcript.getByText("line 80").first()).toBeAttached();
    await expect.poll(fromEnd).toBeLessThan(80);
    await composer.fill("draft for the first");
    await attach("first.txt");
    await transcript.evaluate((element) => {
      element.scrollTop = Math.round(element.scrollHeight / 3);
      element.dispatchEvent(new Event("scroll"));
    });
    const place = await scrollTop();

    // Opening the list, pinning it or closing it leaves the reader where they were.
    if (mode === "over the page") {
      await bar.getByRole("button", { name: "Chat", exact: true }).click();
      await expect(list).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
      expect(await scrollTop()).toBe(place);
    } else {
      await expect(list).toBeVisible();
    }
    await expect(composer).toHaveValue("draft for the first");

    await chooseChat(second);
    await composer.fill("draft for the second");
    await attach("second.txt");

    await chooseChat(first);
    await expect(composer).toHaveValue("draft for the first");
    await expect(page.getByText("first.txt", { exact: true })).toBeVisible();
    await expect(page.getByText("second.txt", { exact: true })).toHaveCount(0);
    // Another chat and back lands on the latest message, as it does without the new look.
    await expect.poll(fromEnd).toBeLessThan(80);

    // Narrower, a pinned list lies over the page. Nothing is lost on the way there and back.
    await page.setViewportSize({ width: 1024, height: 900 });
    await chooseChat(second);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(composer).toHaveValue("draft for the second");
    await expect(page.getByText("second.txt", { exact: true })).toBeVisible();
  });
}

test("a long title stays in the pinned column, and pinning keeps the sentence being read", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await signup(page, `chat-pin-${Date.now()}@secondfire.test`, "password12", "Robin Example");
  await completeOnboarding(page);
  const bot = activeBotId(page);
  await rpc(page, "botSections/create", { botId: bot, name: "A".repeat(60) });
  // Paragraphs long enough to wrap differently once the chat gives the list its column.
  const history = Array.from(
    { length: 60 },
    (_, line) => `paragraph ${line + 1}: ${"words that run on to the edge ".repeat(6)}`,
  ).join("\n\n");
  await rpc(page, "threads/send", { botId: bot, text: history, clientNonce: "history" });
  // The answer must be in before the reading place is taken, or it would move it.
  await expect
    .poll(
      async () =>
        (await rpc<{ run?: { status: string } | null }>(page, "threads/get", { botId: bot })).run
          ?.status ?? "done",
      { timeout: 30_000 },
    )
    .not.toMatch(/running|queued/);
  await page.addInitScript((mark) => {
    document.addEventListener(
      "readystatechange",
      () => {
        document.documentElement.dataset[mark] = "true";
      },
      { once: true },
    );
  }, RENDERER_MARK);
  await page.reload({ waitUntil: "domcontentloaded" });
  const settings = await openUserSettings(page);
  await settings.getByTestId("new-look-switch").click();
  const bar = page.getByTestId("look-bar");
  await expect(bar).toBeVisible();
  await settings.getByRole("button", { name: "Close user settings" }).click();

  const transcript = page.getByTestId("transcript");
  await expect(transcript.getByText("paragraph 60").first()).toBeAttached();
  /** Where the sentence starts, from the top of the chat; optionally scrolls it there first. */
  const sentence = (scroll: boolean) =>
    transcript.evaluate((element, move) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const at = node.textContent?.indexOf("paragraph 30:") ?? -1;
        if (at < 0) continue;
        const range = document.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + 13);
        const from = () => range.getBoundingClientRect().top - element.getBoundingClientRect().top;
        if (move) {
          element.scrollTop += from() - 100;
          element.dispatchEvent(new Event("scroll"));
        }
        return { top: from(), height: element.clientHeight };
      }
      return null;
    }, scroll);
  await expect.poll(() => sentence(false)).not.toBeNull();
  await expect
    .poll(() =>
      transcript.evaluate(
        (element) => element.scrollHeight - element.scrollTop - element.clientHeight,
      ),
    )
    .toBeLessThan(200);
  await sentence(true);
  await bar.getByRole("button", { name: "Chat", exact: true }).click();
  const list = page.getByTestId("look-chats");
  await list.getByRole("button", { name: "Keep the list open" }).click();
  await expect(list).toHaveAttribute("data-docked", "true");

  const listBox = (await list.boundingBox())!;
  const chatBox = (await transcript.boundingBox())!;
  expect(listBox.x + listBox.width).toBeLessThanOrEqual(chatBox.x + 1);
  await expect
    .poll(async () => {
      const place = (await sentence(false))!;
      return place.top >= 0 && place.top < place.height;
    })
    .toBe(true);
});

test("Customize saves rapid clicks and keyboard changes while the tiles fade", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await signup(page, `tiles-${Date.now()}@secondfire.test`, "password12", "Taylor Example");
  await completeOnboarding(page);
  for (const name of ["Research", "Notes"]) {
    await rpc(page, "bots/create", {
      name,
      description: "",
      instructions: "",
      notifyOnFinish: true,
      computerMode: "team",
    });
  }
  await markBuild(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  const settings = await openUserSettings(page);
  await settings.getByTestId("new-look-switch").click();
  await settings.getByRole("button", { name: "Close user settings" }).click();
  await page.getByTestId("look-bar").getByRole("link", { name: "Home", exact: true }).click();
  const customize = page.getByRole("button", { name: "Customize", exact: true });
  await customize.click();
  const working = page.getByRole("switch", { name: "At work now" });
  const finished = page.getByRole("switch", { name: "Last finished chats" });
  await expect(working).toBeChecked();
  await expect(finished).toBeChecked();
  // Locator clicks would wait for a transition to uncover the second control.
  await working.click({ trial: true });
  const box = await finished.boundingBox();
  if (!box) throw new Error("Missing second switch");
  await working.click();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(finished).toHaveAttribute("aria-checked", "false");
  await expect(working).toHaveAttribute("aria-checked", "false");
  await working.press("Space");
  await working.press("Enter");
  await expect(working).toBeFocused();
  await expect(working).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await page.reload({ waitUntil: "domcontentloaded" });
  await customize.click();
  await expect(working).toHaveAttribute("aria-checked", "false");
  await expect(finished).toHaveAttribute("aria-checked", "false");
});
