import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { KoalaLogoAvatar } from "./koala-logo-avatar.js";
import { LogoAvatar } from "./logo-avatar.js";

// Koala fork: the koala's own tests are in koala-logo-avatar.test.tsx and koala-face.test.tsx.
it("is the koala", () => {
  expect(LogoAvatar).toBe(KoalaLogoAvatar);
  expect(renderToString(<LogoAvatar />)).toContain('class="koala-face');
});
