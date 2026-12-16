import { rmSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { message } from "./email.js";
import { fakeEmailStrings, writeEmailCopyDir } from "./email-copy/email-copy.test-support.js";
import { welcomeEmail } from "./welcome-email.js";

afterEach(() => vi.unstubAllEnvs());

it("keeps repository promotion out of both welcome formats and changes only the publisher", async () => {
  const dir = writeEmailCopyDir({
    welcome: { en: { ...fakeEmailStrings("welcome"), signature: "Inbox Zero Inc." } },
  });
  const recipient = { email: "reader@example.test", name: "Rakazo" };
  const unsubscribe = "https://example.test/unsubscribe";
  try {
    vi.stubEnv("EMAIL_COPY_DIR", dir);
    vi.stubEnv("KOALA_PILOT", "1");
    const branded = await welcomeEmail(recipient, unsubscribe, "it");
    for (const body of [branded.html, branded.text]) {
      expect(body).toContain("Koala Manager");
      expect(body).not.toMatch(/Inbox Zero|github\.com|Test star/i);
      expect(body).toContain(recipient.name);
      expect(body).toContain(unsubscribe);
      expect(body).toContain("Test communityTitle");
    }

    vi.stubEnv("KOALA_PILOT", "0");
    const original = await welcomeEmail(recipient, unsubscribe);
    for (const body of [original.html, original.text]) {
      expect(body).toContain("Inbox Zero Inc.");
      expect(body).toContain("github.com/elie222/rakazo");
      expect(body).toContain("Test starTitle");
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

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
