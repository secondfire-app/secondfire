import { BOT_COLOR_LIST } from "@rakazo/contracts";
import { contrastRatio, seededLogoAvatarColor } from "@rakazo/core";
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

  it("leaves a manually selected shape intact", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_3" avatarSet="rakazo" />);
    expect(html).toContain("bot-character-eyes");
    expect(html).not.toContain("bot-avatar-body.png");
  });

  it("does not load arbitrary avatar URLs", () => {
    const html = renderToString(<LogoAvatar avatarValue="https://example.test/track.png" />);
    expect(html).not.toContain("example.test");
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
  });

  it.each(["#101014", "#FAFAFA", ...BOT_COLOR_LIST.map(({ hex }) => hex)])(
    "keeps gray faces legible on %s",
    (hex) => {
      const html = renderToString(<LogoAvatar identity="contrast-sample" avatarValue={hex} />);
      expect(html).toContain(`data-color="${hex}"`);
      expect(html).toContain(`rx="12" fill="${hex}"`);
      const theme = html.match(/data-tema="(chiaro|scuro)"/)?.[1];
      const face = theme === "chiaro" ? "#0B0B0B" : "#FFFFFF";
      expect(contrastRatio(hex, face)).toBeGreaterThanOrEqual(3);
      expect(html).toContain(`fill="${face}"`);
    },
  );

  it("uses the black tile for the product logo", () => {
    expect(renderToString(<LogoAvatar />)).toContain('data-color="#0B0B0B"');
  });
});
