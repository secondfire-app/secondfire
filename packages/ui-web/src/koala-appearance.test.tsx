import { KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/contracts";
import { koalaDrawing, koalaFacetPaths, koalaFurTones } from "@rakazo/core";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { LogoAvatar } from "./logo-avatar.js";

const SIZES = [20, 28, 36, 44, 48, 64, 112, 128, 148];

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

  it("renders the saved look instead of the default one", () => {
    const classic = renderToStaticMarkup(<LogoAvatar />);
    const saved = renderToStaticMarkup(
      <LogoAvatar koalaAppearance={{ ears: "ciuffo", nose: "triangolo", fur: "medio" }} />,
    );
    expect(saved).not.toEqual(classic);
    expect(saved).toContain('data-ears="ciuffo"');
    expect(saved).toContain('data-nose="triangolo"');
    expect(saved).toContain('data-fur="medio"');
  });

  it("draws a look still saved in the old format through its new shapes", () => {
    const old = renderToStaticMarkup(
      <LogoAvatar koalaAppearance={{ ears: "punta", nose: "rombo" } as never} />,
    );
    expect(old).toContain('data-ears="piegate"');
    expect(old).toContain('data-nose="classico"');
    expect(old).toContain('data-fur="chiaro"');
  });

  it("draws the starting koala for shapes it does not know, and never throws", () => {
    for (const koalaAppearance of [
      { ears: "nuove", nose: "nuovo", fur: "scuro" },
      { ears: "piegate", nose: "nuovo" },
      { fur: "medio" },
      {},
    ]) {
      const html = renderToStaticMarkup(
        <BotAvatar color="#2A92FE" koalaAppearance={koalaAppearance as never} size={48} />,
      );
      expect(html).toContain('data-parte="orecchio-sinistro"');
      expect(html).toMatch(/data-nose="(classico|largo|lungo|triangolo|piccolo)"/);
      expect(html).toMatch(/data-ears="(classiche|piegate|ciuffo|alte)"/);
    }
  });

  it.each(SIZES)("at %i px draws every one of the forty looks from the shared drawing", (size) => {
    for (const ears of KOALA_EARS)
      for (const nose of KOALA_NOSES)
        for (const fur of KOALA_FURS) {
          const appearance = { ears, nose, fur };
          const html = renderToStaticMarkup(
            <BotAvatar
              color="#2A92FE"
              identity="legale"
              koalaAppearance={appearance}
              size={size}
            />,
          );
          // Koala fork: an agent's koala is the colored one (19/11/2026).
          const drawing = koalaDrawing(appearance, "#2A92FE", size, true);
          for (const part of [drawing.leftEar, drawing.rightEar, drawing.head])
            for (const { d, fill } of koalaFacetPaths(part))
              expect(html).toContain(`<path d="${d}" fill="${fill}"`);
          expect(html).toContain(`<path d="${drawing.nose.path}"`);
          expect(html.includes("<ellipse")).toBe(size >= 28);
          expect(html).toContain(`width="${size}" height="${size}"`);
          expect(html).toContain(koalaFurTones("#2A92FE", fur).t1);
        }
  });

  // Koala fork: with the dark nose every color goes with medium fur (19/11/2026).
  it("keeps medium fur for every color, green included", () => {
    const html = renderToStaticMarkup(
      <BotAvatar
        color="#00C972"
        koalaAppearance={{ ears: "alte", nose: "lungo", fur: "medio" }}
        size={48}
      />,
    );
    expect(html).toContain('data-fur="medio"');
    expect(html).toContain('data-color="#00C972"');
    expect(html).toContain(koalaFurTones("#00C972", "medio").t2);
  });
});
