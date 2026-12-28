import { BOT_COLOR_LIST, BotAvatarValueSchema } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { contrastRatio } from "../bot-avatar-colors.js";
import {
  cloudWhite,
  flameArt,
  flameLook,
  flameNotification,
  flames,
  flameValue,
  newFlameInput,
} from "./index.js";
import { jobTerms, suggestedShape } from "./objects.js";
import { widgetFlame } from "./widget.js";

it("keeps all 144 combinations across a save, including the last four shapes", () => {
  const values = new Set<string>();
  for (const [shape] of flames.entries()) {
    for (const { hex: color, fill } of flames) {
      const raw = flameValue(shape, color);
      expect(flameLook(BotAvatarValueSchema.parse(raw), "agent")).toEqual({ shape, color });
      expect(flameArt(raw, "agent", 22).color).toBe(fill);
      values.add(raw);
    }
  }
  expect(values.size).toBe(144);
});

it("uses all twelve profiles before a repeat and honors a manual choice on a space change", () => {
  const bots: { id: string; color: string }[] = [];
  for (let i = 0; i < 24; i++) {
    const look = { id: `agent-${i}`, identity: "unused", color: "#FFFFFF" };
    const next = newFlameInput(look, bots);
    expect(newFlameInput(look, [...bots].reverse())).toEqual(next);
    expect(next.id).toBe(look.id);
    bots.push(next);
  }
  const looks = bots.map(({ id, color }) => flameLook(color, id));
  for (const [shape, { hex }] of flames.entries()) {
    expect(looks.slice(0, 12)).toContainEqual({ shape, color: hex });
    expect(looks.filter((entry) => entry.shape === shape)).toHaveLength(2);
  }
  const manual = { ...bots[0]!, identity: "unused" };
  expect(newFlameInput(manual, bots)).toEqual(bots[0]);
});

it("keeps identity-based fallbacks and the tint of a saved outfit", () => {
  for (let i = 0; i < 256; i++) {
    const id = `bot-${i}`;
    const fallback = flameLook("", id);
    expect(flameLook("data:image/png;base64,abc", id)).toEqual(fallback);
    expect(flameLook(`/api/v1/bot-avatars/space/bot/${"a".repeat(32)}`, id)).toEqual(fallback);
    expect(flameLook("broken", id)).toEqual(fallback);
    expect(flameLook("#8B5CF6::wear_book.rain.pilot", id)).toEqual(flameLook("#8B5CF6", id));
    expect(fallback.color).toBe(flames[fallback.shape]!.hex);
  }
});

it.each(["#123456", "#aB3", "#FFF", "#fff", "#000"])(
  "keeps a custom color %s across a shape change and in notifications",
  (hex) => {
    const look = flameLook(hex, "bot");
    expect(look.color).toBe(hex);
    const value = flameValue(11, look.color);
    const art = flameArt(value, "bot", 96);
    expect(art).toMatchObject({ shape: 11, color: hex });
    expect(contrastRatio(art.eyeColor, art.color)).toBeGreaterThanOrEqual(3);
    const svg = decodeURIComponent(flameNotification({ id: "bot", color: value }));
    expect(svg).toContain(`fill="${hex}"`);
    expect(svg).toContain(art.body);
    expect(svg).toContain(art.eyes);
  },
);

function expectSavedHue(hex: string, color: string) {
  const identity = "agent";
  expect(flameLook(hex, identity)).toEqual({ shape: flameLook("", identity).shape, color });
  const savedShapes = [10, 4, 1, 2, 11, 3, 0, 6, ...flames.keys()];
  for (const [index, shape] of savedShapes.entries()) {
    const saved = `${hex.toLowerCase()}::shape_${index}`;
    expect(flameLook(saved, identity)).toEqual({ shape, color });
  }
}

it.each(BOT_COLOR_LIST)(
  "keeps the original $id hue for names and both generations of hex values",
  ({ id, name, hex, previousHex }) => {
    const expected: Record<string, string> = {
      white: "#FAFBFF",
      violet: "#9963FF",
      green: "#00D582",
      orange: "#FF8029",
      cyan: "#04D7DC",
      blue: "#389BFF",
      yellow: "#FFCE21",
      brown: "#FF8029",
      red: "#FF514D",
      magenta: "#E555FF",
      gray: "#98999F",
    };
    const color = expected[id]!;
    expect(flameLook(id, "agent").color).toBe(color);
    expect(flameLook(name, "agent").color).toBe(color);
    expectSavedHue(hex, color);
    if (previousHex) expectSavedHue(previousHex, color);
    if (id === "yellow") expectSavedHue("#FFDB38", color);
  },
);

it.each([
  ["antique rose", "#AC5F70", "#FF3096"],
  ["sage", "#557E6E", "#00D582"],
  ["mauve", "#886C93", "#9963FF"],
  ["terracotta", "#9E6864", "#FF514D"],
  ["lavender", "#797291", "#9963FF"],
  ["denim", "#58799A", "#389BFF"],
  ["ochre", "#897440", "#FFCE21"],
  ["olive", "#697C52", "#AAE52A"],
  ["petrol", "#437E89", "#04D7DC"],
  ["heather", "#9B6680", "#FF3096"],
  ["slate", "#6C7782", "#98999F"],
  ["jade", "#2C8374", "#04D7DC"],
])("keeps the December 16 %s hue on every shape", (_name, hex, color) => {
  expectSavedHue(hex, color);
});

it("keeps all twelve silhouettes distinct with legible dark eyes at both sizes", () => {
  for (const size of [14, 16, 20, 22, 24, 28, 32, 40, 96]) {
    const outlines = new Set<string>();
    for (const [shape, { hex }] of flames.entries()) {
      const art = flameArt(flameValue(shape, hex), "id", size);
      expect(art.units).toBe(size < 32 ? 24 : 32);
      expect(art.eyes.split("M")).toHaveLength(3);
      expect(art.eyeColor).toBe("#17171C");
      expect(contrastRatio(art.eyeColor, art.color)).toBeGreaterThanOrEqual(5);
      if (hex === cloudWhite) {
        expect(contrastRatio(art.edge!, art.color)).toBeGreaterThanOrEqual(3);
      } else {
        expect(art.edge).toBeUndefined();
      }
      outlines.add(art.body);
    }
    expect(outlines.size).toBe(12);
  }
});

it("uses the display tint in notifications and curved contours in polygon-only widgets", () => {
  for (const [shape, { hex, fill }] of flames.entries()) {
    const bot = { id: "agent", color: flameValue(shape, hex) };
    expect(decodeURIComponent(flameNotification(bot))).toContain(`fill="${fill}"`);
    const { color, flame } = widgetFlame(bot);
    expect(color).toBe(fill);
    expect(flame.body).toHaveLength(1);
    expect(flame.eyes).toHaveLength(2);
    expect(flame.darkEyes).toBe(true);
    for (const outline of [...flame.body, ...flame.eyes]) {
      expect(outline.length).toBeGreaterThan(8);
      for (const point of outline) {
        expect(point).toHaveLength(2);
        expect(point.every((n) => n > 0 && n < 32)).toBe(true);
      }
    }
  }
  expect(widgetFlame({ id: "agent", color: "#fff" })).toMatchObject({
    color: "#ffffff",
    flame: { darkEyes: true, outline: true },
  });
});

it("suggests work objects only on creation, with explicit choices ahead of name and description", () => {
  const look = { id: "agent", identity: "unused", color: "#FFFFFF" };
  const names = [
    "Agenda",
    "Contabilità",
    "Clienti",
    "Scadenze",
    "Contratti",
    "Archivio",
    "Posta",
    "Acquisti",
    "Preventivi",
    "Personale",
    "Progetti",
    "Assistenza",
  ];
  const terms = [
    "calendar",
    "invoices",
    "customers",
    "deadlines",
    "contracts",
    "archive",
    "mail",
    "purchasing",
    "quotes",
    "staff",
    "projects",
    "support",
  ];
  for (const [i, name] of names.entries()) {
    const suggested = newFlameInput(look, [], name, "support");
    expect(flameLook(suggested.color).shape).toBe(12 + i);
    expect(newFlameInput(look, [], "Nova", `Handles ${terms[i]}`)).toEqual(suggested);
    expect(newFlameInput({ ...look, ...suggested }, [], "Calendar")).toEqual(suggested);
  }
  expect(newFlameInput(look, [], "Impostazioni")).toEqual(newFlameInput(look, []));
});

it("shares object layers with widgets and notifications at every tint", () => {
  for (let shape = 12; shape < 24; shape++) {
    for (const { hex } of flames) {
      const bot = { id: "agent", color: BotAvatarValueSchema.parse(flameValue(shape, hex)) };
      const art = flameArt(bot.color, bot.id, 96);
      expect(art.shape).toBe(shape);
      expect(contrastRatio(art.eyeColor, art.color)).toBeGreaterThanOrEqual(4.5);
      expect(decodeURIComponent(flameNotification(bot))).toContain(art.detail);
      const { flame } = widgetFlame(bot);
      expect((flame.back?.length ?? 0) + (flame.front?.length ?? 0)).toBeGreaterThan(0);
    }
  }
});

it("keeps unknown indices in the old simple shape cycle", () => {
  expect(flameLook("#abc::shape_44").shape).toBe(0);
});

it.each(["Contabilita", "CONTABILITA", "Contabilita\u0300"])(
  "suggests the calculator for %s regardless of accents",
  (name) => {
    expect(suggestedShape(name, "")).toBe(13);
    expect(suggestedShape("Nova", name)).toBe(13);
  },
);

it("assigns each normalized term to one job and keeps phrases together", () => {
  const terms = jobTerms.map(([term]) => term);
  expect(new Set(terms).size).toBe(terms.length);
  for (const [term, shape] of jobTerms) {
    expect(suggestedShape("Nova", term)).toBe(shape);
  }
  expect(suggestedShape("Risorse del progetto", "")).toBe(22);
  expect(suggestedShape("Human resources", "sales")).toBe(21);
  expect(suggestedShape("Risorse umane", "")).toBe(21);
  expect(suggestedShape("Vendite", "ordini")).toBe(20);
  expect(suggestedShape("Avvocato", "fattura")).toBe(16);
  expect(suggestedShape("Warehouse", "")).toBe(17);
});
