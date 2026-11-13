import { expect, test } from "@playwright/test";

test("keeps the error pose with motion off, small size, pause and reduced motion", async ({
  page,
}) => {
  await page.goto("/e2e/fixtures/koala-error-pose.html");
  for (const label of ["Motion off", "Small", "Paused", "Reduced"]) {
    const avatar = page.getByRole("img", { name: label, exact: true });
    if (label === "Paused")
      await avatar.evaluate((node) => node.setAttribute("data-paused", "true"));
    if (label === "Reduced") await page.emulateMedia({ reducedMotion: "reduce" });
    await expect
      .poll(() =>
        avatar.evaluate((node) => {
          const eye = getComputedStyle(node.querySelector('[data-parte="occhio-sinistro"]')!);
          const ear = getComputedStyle(node.querySelector('[data-parte="orecchio-sinistro"]')!);
          return {
            scale: new DOMMatrix(eye.transform).d,
            earY: new DOMMatrix(ear.transform).f,
            animation: eye.animationName,
          };
        }),
      )
      .toEqual({ scale: 0.35, earY: 1.6, animation: "none" });
  }
});
