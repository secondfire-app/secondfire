import { readFileSync } from "node:fs";
import path from "node:path";
import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { notificationAvatarSource, seededLogoAvatarColor } from "@rakazo/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { LogoAvatar } from "./logo-avatar.js";

describe("logo-derived avatar prototype", () => {
  it("uses the shared identity colour during SSR when no saved choice is supplied", () => {
    for (const identity of ["seed-bot-1", "seed-bot-2"]) {
      const expected = seededLogoAvatarColor(identity);
      expect(renderToString(<LogoAvatar identity={identity} />)).toContain(
        `data-color="${expected}"`,
      );
      expect(
        renderToString(<BotAvatar color="" identity={identity} avatarSet="rakazo" />),
      ).toContain(`data-color="${expected}"`);
    }
  });
  it("renders the supplied six-part Koala with an accessible name", () => {
    const html = renderToString(<LogoAvatar activity="reading" label="Inbox is reading" />);
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
    expect(html).not.toContain("<filter");
    expect([...html.matchAll(/data-parte=/g)]).toHaveLength(6);
    expect(html).toContain('data-stato="pensa"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Inbox is reading"');
  });

  it("renders repeated avatars without duplicate SVG ids", () => {
    const html = renderToString(
      <>
        <LogoAvatar />
        <LogoAvatar />
      </>,
    );
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    ["idle", "fermo"],
    ["writing", "scrive"],
    ["error", "errore"],
    ["reading", "pensa"],
    ["computer", "pensa"],
    ["waiting", "pensa"],
    ["thinking", "pensa"],
    ["working", "pensa"],
  ] as const)("maps %s to %s", (activity, state) => {
    expect(renderToString(<LogoAvatar activity={activity} />)).toContain(`data-stato="${state}"`);
  });

  it.each([16, 20])("keeps %spx avatars still", (size) => {
    const html = renderToString(<LogoAvatar activity="writing" size={size} />);
    expect(html).toContain('data-motion="false"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("leaves an uploaded avatar intact", () => {
    const html = renderToString(<BotAvatar color="data:image/png;base64,abc" avatarSet="rakazo" />);
    expect(html).toContain('src="data:image/png;base64,abc"');
    expect(html).not.toContain("bot-avatar-body.png");
  });

  it("renders a legacy selected shape as the Koala", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_3" avatarSet="rakazo" />);
    expect(html).toContain('data-parte="naso"');
    expect(html).not.toContain("bot-avatar-body.png");
  });

  it("does not load arbitrary avatar URLs", () => {
    const html = renderToString(<LogoAvatar avatarValue="https://example.test/track.png" />);
    expect(html).not.toContain("example.test");
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
  });

  it.each(["#101014", "#FAFAFA", "#888", "#999999", ...BOT_COLOR_LIST.map(({ hex }) => hex)])(
    "keeps the approved black tile and light Koala, tinting only the nose for %s",
    (hex) => {
      const html = renderToString(<LogoAvatar identity="sample" avatarValue={hex} />);
      const neutral = [
        "#101014",
        "#fafafa",
        "#ffffff",
        "#000000",
        "#0b0b0b",
        "#888",
        "#999999",
        "#94a3b8",
      ].includes(hex.toLowerCase());
      const nose = hex.toLowerCase() === "#94a3b8" ? "#64748B" : neutral ? "#0B0B0B" : hex;
      expect(html).toContain('rx="12" fill="#0B0B0B"');
      expect(html).toContain('fill="#FFFFFF"');
      expect(html).toMatch(new RegExp(`data-parte="naso"><polygon[^>]+fill="${nose}"`));
      expect(html).toMatch(/data-parte="occhio-sinistro"><polygon[^>]+fill="#0B0B0B"/);
      expect(html).toMatch(/data-parte="occhio-destro"><polygon[^>]+fill="#0B0B0B"/);
      const notification = decodeURIComponent(
        notificationAvatarSource({ id: "sample", color: hex, avatarSet: "rakazo" }),
      );
      expect(notification).toContain('rx="12" fill="#0B0B0B"');
      expect(notification).toContain(
        `points="28,25.5 33,31.5 32,40.5 24,40.5 23,31.5" fill="${nose}"`,
      );
    },
  );

  it("uses the black tile for the product logo", () => {
    expect(renderToString(<LogoAvatar />)).toContain('data-color="#0B0B0B"');
  });
});

/** The designer's source and the shipped copy must carry the same motion values. */
describe.each([
  ["shipped", path.resolve(import.meta.dirname, "logo-avatar.css")],
  [
    "designer source",
    path.resolve(import.meta.dirname, "../../../assets-koala/logo/animato/koala-animato.css"),
  ],
])("Koala motion values in the %s stylesheet", (_label, file) => {
  const css = readFileSync(file, "utf8");
  const frames = (name: string) => {
    const block = css.match(new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
    return Object.fromEntries(
      [...block.matchAll(/(\d+)% \{\s*transform: ([^;]+);/g)].map((m) => [m[1], m[2]]),
    );
  };

  it.each(["sinistro", "destro"])("pensa slides the %s eye 1.4px each way", (side) => {
    expect(frames(`koala-pensa-occhio-${side}`)).toEqual({
      "0": "translate(1.4px, -1px) rotate(0deg) scale(1, 1)",
      "50": "translate(-1.4px, -1px) rotate(0deg) scale(1, 1)",
      "100": "translate(1.4px, -1px) rotate(0deg) scale(1, 1)",
    });
    expect(css).toContain(`koala-pensa-occhio-${side} 2400ms`);
  });

  it("pensa tilts the ears 10deg", () => {
    expect(frames("koala-pensa-orecchio-sinistro")["25"]).toBe(
      "translate(0px, 0px) rotate(10deg) scale(1, 1)",
    );
    expect(frames("koala-pensa-orecchio-destro")["75"]).toBe(
      "translate(0px, 0px) rotate(-10deg) scale(1, 1)",
    );
  });

  it.each(["sinistro", "destro"])("errore narrows the %s eye to half height", (side) => {
    expect(frames(`koala-errore-occhio-${side}`)).toEqual({
      "0": "translate(0px, 0px) rotate(0deg) scale(1, 1)",
      "12": "translate(-1.6px, 0px) rotate(0deg) scale(1, 0.85)",
      "28": "translate(1.6px, 0px) rotate(0deg) scale(1, 0.6)",
      "44": "translate(-1.1px, 0px) rotate(0deg) scale(1, 0.55)",
      "60": "translate(1.1px, 0px) rotate(0deg) scale(1, 0.5)",
      "76": "translate(0px, 0px) rotate(0deg) scale(1, 0.5)",
      "100": "translate(0px, 0px) rotate(0deg) scale(1, 0.5)",
    });
    expect(css).toMatch(
      new RegExp(
        `\\[data-stato="errore"\\] \\[data-parte="occhio-${side}"\\] \\{\\s*transform: translate\\(0px, 0px\\) rotate\\(0deg\\) scale\\(1, 0\\.5\\);`,
      ),
    );
    expect(css).not.toContain("scale(1, 0.35)");
  });
});
