import { expect, test } from "@playwright/test";
import { captureScreenshot } from "../helpers/helpers";

test("a missing entry reloads once and leaves the next try to the user", async ({
  page,
}, testInfo) => {
  let navigations = 0;
  await page.route("**/*", (route) => {
    const request = route.request();
    if (request.isNavigationRequest()) navigations++;
    const path = new URL(request.url()).pathname;
    if (navigations <= 2 && /^\/(src\/main\.tsx|assets\/(main|index)-[^/]+\.js)$/.test(path)) {
      return route.abort("aborted");
    }
    return route.continue();
  });
  await page.goto("/app", { waitUntil: "commit" });
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  expect(navigations).toBe(2);
  await captureScreenshot(page, testInfo, "startup-retry");
  await page.context().setOffline(true);
  await expect(page.getByRole("button", { name: "Offline" })).toBeDisabled();
  await page.context().setOffline(false);
  await expect(retry).toBeEnabled();
  expect(navigations).toBe(2);
  await retry.click();
  await expect(page.locator("#root > *").first()).toBeAttached();
  expect(navigations).toBe(3);
});
