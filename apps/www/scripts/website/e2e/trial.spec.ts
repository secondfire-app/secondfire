import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce", viewport: { width: 320, height: 568 } });

test("the guided demo preview stays local and clears on dismissal", async ({ page }) => {
  await page.goto("/en/guide/#story");
  const open = page.locator("#open-trial");
  await open.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.context().setOffline(true);
  const transfers: string[] = [];
  page.on("request", (request) => {
    if (["document", "xhr", "fetch", "ping"].includes(request.resourceType()))
      transfers.push(request.resourceType());
  });

  const email = dialog.getByRole("textbox").first();
  await email.fill("incomplete");
  await email.press("Enter");
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByRole("alert")).toBeVisible();

  const address = "studio@example.invalid";
  await email.fill(address);
  await dialog.getByRole("textbox").last().fill("Assevia 24");
  const job = dialog.getByRole("combobox");
  await job.selectOption({ index: 2 });
  const task = await job.inputValue();
  await email.press("Enter");
  const summary = dialog.locator("dl");
  await expect(summary).toContainText(address);
  await expect(summary).toContainText("Assevia 24");
  await expect(summary).toContainText(task);
  await dialog.locator(".edit").click();
  await expect(email).toHaveValue(address);
  await expect(job).toHaveValue(task);
  await email.press("Enter");
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();

  await open.press("Enter");
  await expect(email).toHaveValue("");
  await expect(dialog.getByRole("textbox").last()).toHaveValue("");
  await expect(summary).not.toContainText(address);
  expect(transfers).toEqual([]);
});
