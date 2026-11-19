import { expect, test } from "@playwright/test";
import { captureScreenshot } from "../helpers/helpers";

test("photo working avatars show a visible ring while idle avatars stay plain", async ({
  page,
}, testInfo) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/e2e/fixtures/avatar-motion.html");

  const working = page.locator(".avatar-working");
  await expect(working).toBeVisible();
  await expect(working).toHaveAttribute("data-working", "true");
  const picture = working.locator(".rakazo-bot-avatar-picture");
  const ring = working.locator(".rakazo-bot-avatar-ring");
  await expect(picture).toBeVisible();
  await expect(ring).toBeVisible();

  const overflow = await working.evaluate((el) => getComputedStyle(el).overflowX);
  const pictureOverflow = await picture.evaluate((el) => getComputedStyle(el).overflowX);
  const ringAnimation = await ring.evaluate((el: SVGElement) => getComputedStyle(el).animationName);
  const ringColor = await ring.locator("circle").evaluate((el) => getComputedStyle(el).stroke);
  const pictureAnimation = await picture.evaluate((el) => getComputedStyle(el).animationName);
  const workingColor = await page.evaluate(() => {
    const probe = document.createElement("span");
    probe.style.color = "var(--status-working)";
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(overflow).not.toBe("hidden");
  expect(pictureOverflow).toBe("hidden");
  expect(ringAnimation).toBe("rakazo-avatar-spin");
  expect(ringColor).toBe(workingColor);
  expect(pictureAnimation).toBe("rakazo-avatar-breathe");
  const firstPictureTransform = await picture.evaluate((el) => getComputedStyle(el).transform);
  await page.waitForTimeout(300);
  const secondPictureTransform = await picture.evaluate((el) => getComputedStyle(el).transform);
  expect(secondPictureTransform).not.toBe(firstPictureTransform);

  const idle = page.locator(".avatar-idle");
  await expect(idle).toHaveAttribute("data-working", "false");
  await expect(idle.locator(".rakazo-bot-avatar-ring")).toHaveCount(0);
  await expect(idle.locator(".rakazo-bot-avatar-picture")).toHaveCSS("animation-name", "none");
  await expect(page.locator(".avatar-shape-idle")).toHaveAttribute("data-stato", "riposo");
  await expect(page.locator(".avatar-shape-idle .rakazo-bot-avatar-ring")).toHaveCount(0);
  await captureScreenshot(page, testInfo, "avatar-photo-working-and-idle");
});

test("photo avatar animations stay still when reduced motion is enabled", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/e2e/fixtures/avatar-motion.html");

  const avatar = page.locator(".avatar-working");
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveAttribute("data-working", "true");

  const ring = avatar.locator(".rakazo-bot-avatar-ring");
  const picture = avatar.locator(".rakazo-bot-avatar-picture");
  await expect(ring).toBeVisible();
  const snapshot = () =>
    Promise.all([
      ring.evaluate((el: SVGElement) => ({
        animationName: getComputedStyle(el).animationName,
        transform: getComputedStyle(el).transform,
      })),
      picture.evaluate((el) => ({
        animationName: getComputedStyle(el).animationName,
        transform: getComputedStyle(el).transform,
      })),
    ]);
  const first = await snapshot();
  await page.waitForTimeout(300);
  const second = await snapshot();

  expect(first[0]?.animationName).toBe("none");
  expect(first[1]?.animationName).toBe("none");
  expect(second).toEqual(first);
});

test("working legacy shapes use the animated Koala work state without a ring", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/e2e/fixtures/avatar-motion.html");
  const shape = page.locator(".avatar-shape-working");
  await expect(shape).toBeVisible();
  await expect(shape).toHaveAttribute("data-working", "true");
  await expect(shape).toHaveAttribute("data-stato", "lavora");
  await expect(page.locator(".rakazo-bot-avatar-ring")).toHaveCount(1);
  await expect(shape.locator(".rakazo-bot-avatar-ring")).toHaveCount(0);
  await expect(shape.locator(".koala-corpo")).toBeVisible();
  const eye = shape.locator('[data-parte="occhio-sinistro"]');
  await expect(eye).toHaveCSS("animation-name", "koala-lavora-occhi");
  const firstTransform = await eye.evaluate((element) => getComputedStyle(element).transform);
  await expect
    .poll(() => eye.evaluate((element) => getComputedStyle(element).transform))
    .not.toBe(firstTransform);
});

test("legacy avatars use Koala motions and stop while offscreen or hidden", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/e2e/fixtures/avatar-motion.html");
  const avatar = page.locator(".avatar-organic");
  const eye = avatar.locator('[data-parte="occhio-sinistro"]');
  await expect(avatar).toHaveAttribute("data-stato", "riposo");
  await expect(eye).toHaveCSS("animation-name", "koala-riposo-occhi");
  await page.getByRole("button", { name: "Idle", exact: true }).click();
  await expect(avatar).toHaveAttribute("data-stato", "lavora");
  await expect(eye).toHaveCSS("animation-name", "koala-lavora-occhi");
  await avatar.evaluate((svg) => {
    svg.closest<HTMLElement>(".avatar-example")!.style.marginTop = "2200px";
  });
  await expect(avatar).toHaveAttribute("data-paused", "true");
  await expect(eye).toHaveCSS("animation-play-state", "paused");
  await avatar.evaluate((svg) => {
    svg.closest<HTMLElement>(".avatar-example")!.style.marginTop = "0";
  });
  await expect(avatar).toHaveAttribute("data-paused", "false");
  await expect(eye).toHaveCSS("animation-play-state", "running");
  const setHidden = (hidden: boolean) =>
    page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await expect(avatar).toHaveAttribute("data-paused", "true");
  await expect(eye).toHaveCSS("animation-play-state", "paused");
  await setHidden(false);
  await expect(avatar).toHaveAttribute("data-paused", "false");
  await expect(eye).toHaveCSS("animation-play-state", "running");
  await expect(eye).toHaveCSS("animation-name", "koala-lavora-occhi");
});
