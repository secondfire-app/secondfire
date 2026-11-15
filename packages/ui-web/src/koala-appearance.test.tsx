import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { LogoAvatar } from "./logo-avatar.js";

describe("Koala portraits", () => {
  it.each([undefined, "organic", "rakazo"] as const)(
    "renders legacy set %s and old shapes as koalas",
    (avatarSet) => {
      for (const color of ["#2A92FE", "#2A92FE::shape_3"]) {
        const html = renderToStaticMarkup(<BotAvatar color={color} avatarSet={avatarSet} />);
        expect(html).toContain('data-parte="orecchio-sinistro"');
        expect(html).not.toContain("rakazo-organic-avatar");
      }
    },
  );
  it("renders the saved pair instead of the classic fallback", () => {
    const classic = renderToStaticMarkup(<LogoAvatar />);
    const saved = renderToStaticMarkup(
      <LogoAvatar koalaAppearance={{ ears: "punta", nose: "rombo" }} />,
    );
    expect(saved).not.toEqual(classic);
    expect(saved).toContain('data-ears="punta"');
    expect(saved).toContain('data-nose="rombo"');
  });
  it("darkens only the gray nose and preserves white's black nose", () => {
    const gray = renderToStaticMarkup(<BotAvatar color="#94A3B8" />);
    expect(gray).toMatch(/data-parte="naso"><polygon[^>]+fill="#64748B"/);
    const white = renderToStaticMarkup(<BotAvatar color="#FFFFFF" />);
    expect(white).toMatch(/data-parte="naso"><polygon[^>]+fill="#0B0B0B"/);
  });
});
