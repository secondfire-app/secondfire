import { AppLocaleSchema } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { recognitionLocaleTag, speechLocaleTag } from "./calls/speech-locale.js";
import { APP_LOCALE_LABELS, matchUiLocale } from "./locale/ui-locale.js";

describe("Italian app language", () => {
  it("ships alongside the seventeen other languages, including Thai and Vietnamese", () => {
    expect(AppLocaleSchema.options).toHaveLength(18);
    expect(APP_LOCALE_LABELS).toHaveProperty("vi", "Tiếng Việt");
    expect(AppLocaleSchema.safeParse("it").success).toBe(true);
    expect(APP_LOCALE_LABELS).toHaveProperty("it", "Italiano");
    for (const tag of ["it", "it-IT", " IT_it "]) {
      expect(matchUiLocale(tag, AppLocaleSchema.options)).toBe("it");
    }
  });

  it("uses Italian speech even on an English device", () => {
    expect(speechLocaleTag("it")).toBe("it-IT");
    expect(recognitionLocaleTag("it", "en-US")).toBe("it-IT");
    expect(recognitionLocaleTag("it", "it-CH")).toBe("it-CH");
  });
});

it("describes Italian intervals and recognizes the stop command", async () => {
  const { italianInterval, parseMessagingCommand } = await import("./index.js");
  expect(italianInterval(1, "minutes")).toEqual({ lead: "Ogni", detail: "minuto" });
  expect(italianInterval(2, "hours")).toEqual({ lead: "Ogni", detail: "2 ore" });
  expect(italianInterval(5, "days")).toEqual({ lead: "Ogni", detail: "5 giorni" });
  expect(parseMessagingCommand("Fermati!")).toBe("stop");
});
