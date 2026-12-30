import { t } from "@lingui/core/macro";
import { pilotCardTexts as wire } from "@secondfire/contracts";

const says = (): Record<string, string> => ({
  [wire.job]: t({
    message: "Let Pilot do this in its own browser?",
    context: "computer command preview",
  }),
  [wire.step]: t({ message: "Allow this one action?", context: "computer command preview" }),
  [wire.site]: t({
    message: "Let Pilot continue on another site?",
    context: "computer command preview",
  }),
  [wire.same]: t({
    message: "Same task and same ten minutes. The page led there.",
    context: "computer command preview",
  }),
  [wire.minutes]: t({
    message: "Normal clicks and typing for ten minutes. It asks again before anything delicate.",
    context: "computer command preview",
  }),
  [wire.click]: t({ message: "Press", context: "computer command preview" }),
  [wire.enter]: t({ message: "Press the Enter key", context: "computer command preview" }),
  [wire.key]: t({ message: "Press the key", context: "computer command preview" }),
  [wire.type]: t({ message: "Write", context: "computer command preview" }),
  [wire.scroll]: t({ message: "Page scrolled", context: "Pilot history" }),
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
  [wire.message]: t({
    message: "This press may be part of sending a message.",
    context: "computer command preview",
  }),
  [wire.form]: t({
    message: "This press may be part of sending a form.",
    context: "computer command preview",
  }),
  [wire.post]: t({
    message: "This press may be part of publishing something.",
    context: "computer command preview",
  }),
  [wire.booking]: t({
    message: "This press may be part of making a booking.",
    context: "computer command preview",
  }),
  [wire.commit]: t({
    message: "This press may send or pay for something.",
    context: "computer command preview",
  }),
  [wire.risk]: t({
    message: "Freefall's own check sees a risk here.",
    context: "computer command preview",
  }),
  [wire.sends]: t({
    message: "The page tried to send something. It was stopped.",
    context: "computer command preview",
  }),
  [wire.line]: t({
    message: "The site sends something over a connection it keeps open. Pilot cannot see what.",
    context: "computer command preview",
  }),
  [wire.reopens]: t({
    message:
      "If you say yes, the page opens again and Pilot presses once. What the page sends while it opens is not stopped.",
    context: "computer command preview",
  }),
  [wire.leads]: t({ message: "It leads to this site:", context: "computer command preview" }),
  [wire.hidden]: t({
    message: "The page hides which site it leads to.",
    context: "computer command preview",
  }),
  [wire.downloads]: t({ message: "It downloads a file.", context: "computer command preview" }),
  [wire.plain]: t({
    message: "This site is not secure: others on the network could read what you send.",
    context: "computer command preview",
  }),
  [wire.draft]: t({ message: "Only this can leave, once:", context: "computer command preview" }),
  [wire.address]: t({
    message: "It goes to this address of the site:",
    context: "computer command preview",
  }),
  [wire.quiet]: t({
    message: "Technical values it sends along:",
    context: "computer command preview",
  }),
  [wire.code]: t({
    message: "A technical code",
    context: "computer command preview",
  }),
  [wire.time]: t({ message: "The time of the send", context: "computer command preview" }),
  [wire.token]: t({ message: "Read inside a signed code", context: "computer command preview" }),
  [wire.words]: t({
    message: "Read inside a longer technical value",
    context: "computer command preview",
  }),
  [wire.access]: t({
    message:
      "Hidden value: it looks like a key, but Pilot cannot be sure. If you did not expect it, say no.",
    context: "computer command preview",
  }),
  [wire.length]: t({ message: "Number of characters:", context: "computer command preview" }),
  [wire.local]: t({
    message: "On the bot's computer that is:",
    context: "computer command preview",
  }),
  [wire.left]: t({
    message: "The page may leave this out",
    context: "computer command preview",
  }),
  [wire.adds]: t({
    message: "The page also sends this without showing it:",
    context: "computer command preview",
  }),
  [wire.doubt]: t({
    message: "An earlier send on this site may already have gone out. Check before you confirm.",
    context: "computer command preview",
  }),
  [wire.login]: t({ message: "Sign in with the saved login", context: "computer command preview" }),
  [wire.password]: t({
    message: "The password goes straight to the site. The bot does not see it.",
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
  if (!detail || ![wire.job, wire.step, wire.site].some((title) => title === text)) return;
  const said = says();
  const lines = detail.split("\n");
  const change = (at: number, words: Record<string, string>) => {
    // What the server says of one value has a sign that no line of a page has.
    const [, sign = "", line = ""] = lines[at]?.match(/^(◦ )?(.*)$/s) ?? [];
    if (Object.hasOwn(words, line)) lines[at] = sign + words[line]!;
  };
  if (text === wire.step) {
    const [, what] = lines;
    // The control comes after what is written or the key. All that follows it is the server's, and
    // each line of a draft has a sign before it that no line of ours has.
    const name = what === wire.scroll ? 1 : what === wire.type || what === wire.key ? 3 : 2;
    if (what === wire.key) change(2, keys());
    change(1, said);
    if (lines[name] === wire.nameless) change(name, said);
    for (let at = name + 1; at < lines.length; at += 1) change(at, said);
  } else {
    change(lines.length - 1, said);
    // Before it comes an address, or what is said of one.
    if (lines.at(-2) === wire.plain) change(lines.length - 2, said);
  }
  return { text: said[text]!, detail: lines.join("\n") };
}
