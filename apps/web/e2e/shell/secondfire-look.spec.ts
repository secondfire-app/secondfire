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
