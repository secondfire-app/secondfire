import { BOT_COLOR_LIST } from "@rakazo/contracts";
import {
  KOALA_DARK_NOSE,
  koalaFurTones,
  notificationAvatarSource,
  seededLogoAvatarColor,
} from "@rakazo/core";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BotAvatar } from "./bot-avatar.js";
import { KoalaLogoAvatar as LogoAvatar } from "./koala-logo-avatar.js";

describe("the koala as an agent's face", () => {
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

  it("renders the six-part koala with an accessible name when it is the only name", () => {
    const html = renderToString(<LogoAvatar activity="reading" label="Inbox is reading" />);
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
    expect(html).not.toContain("<filter");
    expect([...html.matchAll(/data-parte="([\w-]+)"/g)].map((match) => match[1])).toEqual([
      "orecchio-sinistro",
      "orecchio-destro",
      "testa",
      "naso",
      "occhio-sinistro",
      "occhio-destro",
    ]);
    expect(html).toContain('data-stato="lavora"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Inbox is reading"');
    expect(html).not.toContain("aria-hidden");
  });

  it("hides the decorative koala beside a name from screen readers", () => {
    const html = renderToString(<BotAvatar color="#2A92FE" identity="legale" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('role="img"');
  });

  it("renders repeated avatars without duplicate SVG ids", () => {
    const html = renderToString(
      <>
        <LogoAvatar />
        <LogoAvatar />
      </>,
    );
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    ["idle", "riposo"],
    ["writing", "scrive"],
    ["error", "errore"],
    ["reading", "lavora"],
    ["computer", "lavora"],
    ["working", "lavora"],
    ["waiting", "permesso"],
    ["thinking", "pensa"],
  ] as const)("maps %s to %s", (activity, state) => {
    expect(renderToString(<LogoAvatar activity={activity} />)).toContain(`data-stato="${state}"`);
  });

  it("shows a state the caller asks for instead of the activity", () => {
    const html = renderToString(<LogoAvatar activity="working" state="saluta" size={148} />);
    expect(html).toContain('data-stato="saluta"');
    expect(html).toContain("koala-sorriso");
    expect(renderToString(<BotAvatar color="#2A92FE" state="festeggia" size={64} />)).toContain(
      'data-stato="festeggia"',
    );
  });

  it.each([16, 20, 23])("at %spx nothing moves, not even the blink", (size) => {
    const html = renderToString(<LogoAvatar activity="writing" size={size} />);
    expect(html).toContain('data-stato="riposo"');
    expect(html).toContain('data-motion="false"');
    expect(html).toContain("data-piccolo");
    expect(html).not.toContain("data-respira");
    expect(html).toContain('aria-hidden="true"');
  });

  it("never plays anything where motion is off, but keeps a lasting pose", () => {
    expect(renderToString(<LogoAvatar activity="waiting" motion={false} />)).toMatch(
      /data-stato="permesso"[^>]*data-motion="false"/,
    );
    expect(renderToString(<LogoAvatar state="festeggia" motion={false} />)).toContain(
      'data-stato="riposo"',
    );
  });

  it("leaves an uploaded avatar intact", () => {
    const html = renderToString(<BotAvatar color="data:image/png;base64,abc" avatarSet="rakazo" />);
    expect(html).toContain('src="data:image/png;base64,abc"');
    expect(html).not.toContain("koala-face");
  });

  it("renders a legacy selected shape as the koala", () => {
    const html = renderToString(<BotAvatar color="#8B5CF6::shape_3" avatarSet="rakazo" />);
    expect(html).toContain('data-parte="naso"');
  });

  it("does not load arbitrary avatar URLs", () => {
    const html = renderToString(<LogoAvatar avatarValue="https://example.test/track.png" />);
    expect(html).not.toContain("example.test");
    expect(html).toContain('data-vector-body="true"');
    expect(html).not.toContain("<image");
  });

  // Koala fork, the colored koala (Leonardo, 19/11/2026): the color is the fur's, the nose is
  // dark, and an agent's koala has no tile; notifications keep the white koala on its tile.
  it.each(["#101014", "#FAFAFA", "#888", "#999999", ...BOT_COLOR_LIST.map(({ hex }) => hex)])(
    "colors the fur, keeps the nose dark and draws no tile for %s",
    (hex) => {
      const html = renderToString(<LogoAvatar identity="sample" avatarValue={hex} size={48} />);
      const shown = html.match(/data-color="([^"]+)"/)![1]!;
      expect(html).toContain("data-colorato");
      expect(html).not.toContain('rx="14.5"');
      expect(html).toContain(`offset="0" stop-color="${KOALA_DARK_NOSE.top}"`);
      expect(html).toContain(`offset="1" stop-color="${KOALA_DARK_NOSE.bottom}"`);
      const fills = new Set([...html.matchAll(/ fill="(#[0-9A-Fa-f]{6})"/g)].map((m) => m[1]!));
      const tones = koalaFurTones(shown, "chiaro");
      for (const tone of ["t1", "t2", "t3", "t4", "t5"] as const)
        expect(fills.has(tones[tone])).toBe(true);
      expect(html).toMatch(/data-parte="occhio-sinistro"><rect[^>]+fill="#0B0B0B"/);
      const notification = decodeURIComponent(
        notificationAvatarSource({ id: "sample", color: hex, avatarSet: "rakazo" }),
      );
      expect(notification).toContain('rx="14.5" fill="#0B0B0B"');
      // The push shows the same colored koala, on its dark tile.
      expect(notification).toContain(`stop-color="${KOALA_DARK_NOSE.top}"`);
      expect(notification).toContain(koalaFurTones(shown, "chiaro").t2);
    },
  );

  it("draws the product logo when no agent is given: the soft black nose", () => {
    const html = renderToString(<LogoAvatar />);
    expect(html).toContain('data-color="#0B0B0B"');
    expect(html).toContain('stop-color="#3A3A3A"');
  });

  it("has its dark tile below 112 px and stands bare from there up", () => {
    for (const size of [20, 28, 36, 44, 48, 64]) {
      const html = renderToString(<LogoAvatar size={size} />);
      expect(html).toMatch(/^<svg[^>]*><rect [^>]*rx="14.5"/);
      expect(html).not.toContain("data-grande");
    }
    for (const size of [112, 128, 148]) {
      const html = renderToString(<LogoAvatar size={size} />);
      expect(html).not.toContain('rx="14.5"');
      expect(html).toContain("data-grande");
    }
    expect(renderToString(<LogoAvatar size={128} tile />)).toContain('rx="14.5"');
    // Koala fork: an agent's koala has no tile at any size, in both themes alike.
    for (const size of [20, 24, 32, 40, 56, 64, 128]) {
      const agent = renderToString(<BotAvatar color="#FF781C" identity="bot-1" size={size} />);
      expect(agent).not.toContain('rx="14.5"');
      expect(agent).toContain("data-colorato");
    }
  });

  it("stays light enough for a long roster: no filter, few elements", () => {
    const html = renderToString(
      <LogoAvatar size={48} koalaAppearance={{ ears: "ciuffo", nose: "classico", fur: "medio" }} />,
    );
    expect(html).not.toContain("filter");
    expect([...html.matchAll(/<(path|rect|ellipse|polygon|circle)\b/g)].length).toBeLessThan(26);
    // The colored koala of an agent: no filter either, and fewer elements without its tile.
    const agent = renderToString(
      <LogoAvatar
        identity="bot-1"
        avatarValue="#2A92FE"
        size={48}
        koalaAppearance={{ ears: "ciuffo", nose: "classico", fur: "medio" }}
      />,
    );
    expect(agent).not.toContain("filter");
    expect([...agent.matchAll(/<(path|rect|ellipse|polygon|circle)\b/g)].length).toBeLessThan(25);
  });
});
