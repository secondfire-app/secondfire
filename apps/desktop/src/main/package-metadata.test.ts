import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const packageJson = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, "../../package.json"), "utf8"),
) as {
  productName?: string;
  build?: {
    productName?: string;
    appId?: string;
    copyright?: string;
    dmg?: { background?: string };
    win?: { icon?: string };
    linux?: { icon?: string };
    protocols?: { name: string; schemes: string[] }[];
    mac?: {
      icon?: string;
      extendInfo?: Record<string, string>;
      extraResources?: { from: string; to: string }[];
    };
  };
};

describe("desktop package metadata", () => {
  it("shares the customer-facing name between Electron and electron-builder", () => {
    expect(packageJson.productName).toBe("Koala Manager");
    expect(packageJson.build?.productName).toBeUndefined();
  });

  it("installs as our own app, with the koala icon and no name of the original", () => {
    expect(packageJson.build?.appId).toBe("com.koalamanager.desktop");
    expect(packageJson.build?.mac?.icon).toBe("assets/koala-icon-macos.png");
    // Koala fork: Windows and Linux get the koala too, drawn by scripts/koala-icons.mts.
    expect(packageJson.build?.win?.icon).toBe("assets/koala-icon.ico");
    expect(packageJson.build?.linux?.icon).toBe("assets/koala-icon.png");
    for (const icon of ["koala-icon.ico", "koala-icon.png", "koala-icon-macos.png"])
      expect(
        readFileSync(path.resolve(import.meta.dirname, "../../assets", icon)).length,
      ).toBeGreaterThan(0);
    expect(packageJson.build?.copyright).not.toMatch(/rakazo/i);
    expect(packageJson.build?.dmg?.background).toBe("assets/koala-dmg-background.png");
    const speech = readFileSync(
      path.resolve(import.meta.dirname, "../../native/speech/Info.plist"),
      "utf8",
    );
    expect(speech).toContain("<string>com.koalamanager.desktop.speech</string>");
    expect(speech).not.toMatch(/rakazo/i);
    for (const text of Object.values(packageJson.build?.mac?.extendInfo ?? {})) {
      expect(text).toMatch(/^Koala Manager /);
    }
  });

  it("registers the rakazo:// protocol scheme for packaged installers", () => {
    expect(packageJson.build?.protocols).toContainEqual({
      name: "Koala Manager",
      schemes: ["rakazo"],
    });
  });

  it("ships the macOS server bundle's address only when a release build wrote one", () => {
    expect(packageJson.build?.mac?.extraResources).toContainEqual({
      from: "build/server-bundle.json",
      to: "server-bundle.json",
    });
  });

  it.each(["es", "pl", "it"])("ships a %s version of every macOS permission prompt", (locale) => {
    const strings = readFileSync(
      path.resolve(import.meta.dirname, `../../assets/${locale}.lproj/InfoPlist.strings`),
      "utf8",
    );
    const prompts = Object.keys(packageJson.build?.mac?.extendInfo ?? {}).filter((key) =>
      key.endsWith("UsageDescription"),
    );
    expect(prompts.length).toBeGreaterThan(0);
    for (const key of prompts)
      expect(strings, key).toMatch(new RegExp(`^"${key}" = "Koala Manager .+";$`, "m"));
    expect(packageJson.build?.mac?.extraResources).toContainEqual({
      from: `assets/${locale}.lproj`,
      to: `${locale}.lproj`,
    });
  });
});
