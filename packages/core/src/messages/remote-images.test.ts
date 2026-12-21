import { describe, expect, it } from "vitest";
// SECONDFIRE: data-levels
import {
  installationRemoteImagesDefault,
  normalizeRemoteImagesPreference,
} from "./remote-images.js";

describe("normalizeRemoteImagesPreference", () => {
  it("defaults to on and keeps invalid saved values off", () => {
    expect(normalizeRemoteImagesPreference("on")).toBe("on");
    expect(normalizeRemoteImagesPreference(" ON ")).toBe("on");
    expect(normalizeRemoteImagesPreference("off")).toBe("off");
    expect(normalizeRemoteImagesPreference(null)).toBe("on");
    expect(normalizeRemoteImagesPreference(undefined)).toBe("on");
    expect(normalizeRemoteImagesPreference("nonsense")).toBe("off");
  });

  // SECONDFIRE: data-levels
  it("keeps images waiting for readers who made no choice when the installation says off", () => {
    const unset = installationRemoteImagesDefault(" OFF ");
    expect(normalizeRemoteImagesPreference(null, unset)).toBe("off");
    expect(normalizeRemoteImagesPreference("on", unset)).toBe("on");
    expect(normalizeRemoteImagesPreference(null, installationRemoteImagesDefault(undefined))).toBe(
      "on",
    );
  });
});
