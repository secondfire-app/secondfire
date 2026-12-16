import { afterEach, expect, it, vi } from "vitest";
import { message } from "./email.js";

afterEach(() => vi.unstubAllEnvs());

it("sends a remote PNG fallback and a readable product name when images are blocked", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const mail = await message("reader@example.test", "it", "Example", <p>Example</p>);
  expect(mail.html).toMatch(/<img[^>]*src="https:\/\/secondfire\.app\/secondfire\/icon-192\.png"/);
  expect(mail.html).not.toContain("data:image");
  expect(mail.text).toContain("Secondfire");
  expect(mail.text).not.toContain(".png");
});

it("does not request the preset artwork when the preset is off", async () => {
  vi.stubEnv("KOALA_PILOT", "0");
  const mail = await message("reader@example.test", "en", "Example", <p>Example</p>);
  expect(mail.html).not.toContain("https://secondfire.app/secondfire/");
});
