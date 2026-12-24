import { t } from "@lingui/core/macro";
import { pilotCardTexts as wire } from "@rakazo/contracts";

const says = (): Record<string, string> => ({
  [wire.job]: t({
    message: "Let Pilot do this on the bot's screen?",
    context: "computer command preview",
  }),
  [wire.step]: t({ message: "Allow this one action?", context: "computer command preview" }),
  [wire.minutes]: t({
    message: "Normal clicks and typing for ten minutes. It asks again before anything delicate.",
    context: "computer command preview",
  }),
  [wire.click]: t({ message: "Press", context: "computer command preview" }),
  [wire.enter]: t({ message: "Press the Enter key", context: "computer command preview" }),
  [wire.key]: t({ message: "Press the key", context: "computer command preview" }),
  [wire.type]: t({ message: "Write", context: "computer command preview" }),
  [wire.nameless]: t({
    message: "Something without a readable name",
    context: "computer command preview",
  }),
  [wire.delicate]: t({
    message: "It may send, pay, delete, sign or sign in.",
    context: "computer command preview",
  }),
  [wire.submits]: t({ message: "It sends the form.", context: "computer command preview" }),
  [wire.unsure]: t({
    message: "Pilot cannot tell what this does.",
    context: "computer command preview",
  }),
  [wire.engine]: t({
    message: "Freefall asks before this one.",
    context: "computer command preview",
  }),
});

const keys = (): Record<string, string> => ({
  Space: t({ message: "Space", context: "keyboard key" }),
  "Up arrow": t({ message: "Up arrow", context: "keyboard key" }),
  "Down arrow": t({ message: "Down arrow", context: "keyboard key" }),
  "Left arrow": t({ message: "Left arrow", context: "keyboard key" }),
  "Right arrow": t({ message: "Right arrow", context: "keyboard key" }),
});

/**
 * A card of a Pilot job in the person's language. Only the lines the server wrote change, each in
 * its own place: a page or a task that says the same words stays as it is.
 */
export function pilotCardView({ text, detail }: { text: string; detail?: string }) {
  if (!detail || (text !== wire.job && text !== wire.step)) return;
  const said = says();
  const lines = detail.split("\n");
  const change = (at: number, words: Record<string, string>) => {
    const line = lines.at(at);
    if (line !== undefined && Object.hasOwn(words, line)) lines.splice(at, 1, words[line]!);
  };
  change(-1, said);
  if (text === wire.step) {
    if (lines[1] === wire.key) change(2, keys());
    change(1, said);
    if (lines.at(-2) === wire.nameless) change(-2, said);
  }
  return { text: said[text]!, detail: lines.join("\n") };
}
