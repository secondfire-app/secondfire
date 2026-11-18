import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const app = path.resolve(import.meta.dirname, "..");
const config = JSON.parse(readFileSync(path.join(app, "app.json"), "utf8")) as {
  expo: {
    icon?: string;
    ios?: { icon?: string };
    android?: {
      icon?: string;
      adaptiveIcon?: Record<string, string>;
    };
    web?: { favicon?: string };
  };
};

describe("the phone app's icons", () => {
  it("are the koala on every platform, drawn by scripts/koala-icons.mts", () => {
    const { expo } = config;
    // iPhone and iPad: one full square, no corners, no transparency; the system crops it.
    expect(expo.ios?.icon).toBe("./assets/icon.png");
    const used = [
      expo.icon,
      expo.ios?.icon,
      expo.android?.icon,
      ...Object.values(expo.android?.adaptiveIcon ?? {}),
      expo.web?.favicon,
    ];
    for (const icon of used) {
      expect(icon).toMatch(/^\.\/assets\//);
      expect(existsSync(path.join(app, icon!))).toBe(true);
    }
    expect(JSON.stringify(config)).not.toContain("Rakazo.icon");
  });
});
