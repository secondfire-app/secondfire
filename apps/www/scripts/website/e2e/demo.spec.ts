import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });

test("a reply mentioning the job stays in the decision, including after a memory question", async ({
  page,
}) => {
  await page.goto("/guida/");
  await page.locator(".try").click();
  const field = page.locator(".composer textarea");
  await expect(field).toBeFocused();
  await field.press("Enter");
  const choices = page.locator(".decision button");
  await expect(choices).toHaveCount(2);
  const request = page.locator(".transcript .bubble").first();
  const original = (await request.textContent()) ?? "";
  await field.fill("Devo controllare le due fatture?");
  await field.press("Enter");
  await expect(page.locator(".feedback")).toBeVisible();
  await expect(request).toHaveText(original);
  for (const question of ["Cosa ricordi?", "E cosa ricorda Elio?"]) {
    await field.fill(question);
    await field.press("Enter");
  }
  await field.fill("Prepara la bozza");
  await expect(page.locator(".feedback")).toHaveCount(2);
  await expect(page.locator(".transcript .bubble")).toHaveCount(3);
  await expect(choices).toHaveCount(2);
  await field.press("Enter");
  await expect(page.locator(".outcome")).toBeVisible();
  await expect(choices).toHaveText([/^A/]);
  await expect(page.locator(".feedback")).toHaveCount(2);
});

test("payment terms selected on the simulated computer determine the unsent draft", async ({
  page,
}) => {
  await page.goto("/en/guide/#customer");
  await expect(page.locator(".tasks button").last()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".panels .unread")).toHaveCount(2);
  await page.locator(".panels button").nth(1).click();
  await page.locator(".screen h3 button").click();
  const computer = page.getByRole("dialog");
  await computer.locator(".viewer-heading button").first().click();
  await computer.getByRole("combobox").selectOption("review");
  await expect(computer.locator("tbody tr")).toHaveCount(2);
  await computer.locator("tbody button").last().click();
  await computer.locator(".desk-actions button").click();
  await expect(computer.locator(".document p")).toContainText("45 days");
  await page.keyboard.press("Escape");
  await page.locator(".panels button").first().click();
  await expect(page.locator(".outcome")).toContainText("45 days");
  await expect(page.locator(".phone-answer")).toContainText("45 days");
  await page.locator(".tasks button").first().click();
  await page.locator(".tasks button").last().click();
  await expect(page.locator(".outcome")).toContainText("45 days");
});

test("successive small scrolls reach the demo and requested playback resumes when the page settles", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/guida/");
  await page.locator("astro-island:not([ssr])").waitFor({ state: "attached" });
  await page.locator(".controls button").first().click();
  const drift = await page.locator("#demo").evaluate(async (demo) => {
    await document.fonts.ready;
    const start = window.scrollY;
    const increment = Math.floor(demo.getBoundingClientRect().top / 12);
    for (let i = 0; i < 12; i++) {
      await new Promise(requestAnimationFrame);
      window.scrollBy(0, increment);
    }
    return Math.abs(window.scrollY - start - 12 * increment);
  });
  expect(drift).toBeLessThan(2);
  await expect(page.locator(".exchange")).toBeVisible({ timeout: 8000 });
});
