import type { RunTrigger } from "@secondfire/contracts";
import {
  pointSourceNote,
  STEERING_CONTINUATION_PROMPT,
  teamChatAmbientPrompt,
  teamChatPrompt,
} from "@secondfire/core";
import { jobRequest } from "@secondfire/core/secondfire-home";
import { describe, expect, it } from "vitest";
import {
  appConnectedPrompt,
  botIntroPrompt,
  mcpConnectedPrompt,
} from "../bots/hidden-turns.prompt.js";
import { buildSendPrompt } from "../content/artifacts.js";
import { activityPreview } from "./runs.js";

// Home reads a job from the text the server sends, and the product adds words for the model to it.
// The texts come from the code that writes them, so a new wording cannot reach the screen unseen.
const read = (prompt: string, trigger: RunTrigger = "user") =>
  jobRequest({ trigger, ...activityPreview({ trigger, prompt }) });
const words = (text: string) => ({ kind: "words", text });

const file = (name: string, mimeType = "application/pdf") => ({ name, mimeType, size: 48_213 });

describe("what Home shows of a job", () => {
  it("is what a person wrote, without the notes on files and apps", () => {
    expect(read(buildSendPrompt("Check the oak prices", [file("list.pdf")], ["Gmail"]))).toEqual(
      words("Check the oak prices"),
    );
    expect(read(buildSendPrompt("Check the oak prices", [], ["Gmail"]))).toEqual(
      words("Check the oak prices"),
    );
    // Wherever the server cuts the text, no piece of a note is left behind the words.
    for (let length = 60; length < 125; length++) {
      const text = `Compare the offers ${"x".repeat(length)}`;
      const shown = read(buildSendPrompt(text, [file("offers.pdf")]));
      const kept = shown.kind === "words" ? shown.text.replace(/…$/, "") : "";
      expect(kept).toBe(text.slice(0, 119));
    }
  });

  it("is the name of a file or the words of a voice note sent alone", () => {
    expect(read(buildSendPrompt("", [file('Offer "14".pdf')]))).toEqual(words('Offer "14".pdf'));
    const voice = { ...file("note.m4a", "audio/mp4"), transcript: "Call the site" };
    expect(read(buildSendPrompt("", [voice]), "messaging")).toEqual(words("Call the site"));
    expect(read(buildSendPrompt("", [file("sill.png", "image/png")]))).toEqual({ kind: "other" });
  });

  it("says who wrote from another app, and leaves out what someone pointed at", () => {
    expect(
      read(teamChatPrompt("slack", "Marta", "When does the oak arrive?"), "messaging"),
    ).toEqual(words("Marta: When does the oak arrive?"));
    const update = { provider: "slack", channelId: "C1", rules: "", messages: [] };
    expect(read(teamChatAmbientPrompt({ ...update, channelName: "site" }), "messaging")).toEqual(
      words("#site"),
    );
    expect(read(teamChatAmbientPrompt(update), "messaging")).toEqual({ kind: "other" });
    expect(read('[Group "Family", Marta]: Who buys the bread?', "messaging")).toEqual(
      words("Marta: Who buys the bread?"),
    );
    const source = pointSourceNote({
      kind: "point_source",
      app: "Mail",
      role: "row",
      label: "Order 14",
    });
    expect(read(`${source}\n\nAnswer this one`)).toEqual(words("Answer this one"));
  });

  it("is never what the product tells the model", () => {
    const intro = botIntroPrompt({
      userName: "Marta",
      spaceName: "Site",
      disabledBuiltinTools: [],
    });
    // The first answer makes the job the person's, and its text stays the one of the greeting.
    expect(read(intro, "user")).toEqual({ kind: "opening" });
    expect(read(intro, "created")).toEqual({ kind: "opening" });
    expect(read(appConnectedPrompt("Gmail"), "follow_up")).toEqual({
      kind: "connected",
      app: "Gmail",
    });
    expect(read(mcpConnectedPrompt('Stock "A"'))).toEqual({ kind: "connected", app: 'Stock "A"' });
    expect(read(STEERING_CONTINUATION_PROMPT, "follow_up")).toEqual({ kind: "other" });
    expect(read("Cloud agent ca_31f2 finished", "cloud_agent")).toEqual({ kind: "other" });
  });
});
