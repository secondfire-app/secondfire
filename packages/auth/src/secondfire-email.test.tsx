import { afterEach, expect, it, vi } from "vitest";
import { message } from "./email.js";

afterEach(() => vi.unstubAllEnvs());

it("embeds the product mark without a remote image and keeps the text alternative readable", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  const mail = await message("reader@example.test", "it", "Example", <p>Example</p>);
  expect(mail.html).toContain('src="data:image/png;base64,');
  expect(mail.html).not.toMatch(/<img[^>]*src="https?:/);
  expect(mail.text).toContain("Secondfire");
  expect(mail.text).not.toContain("base64");
});
