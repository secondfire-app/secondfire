import type { MentionTargetInput } from "@secondfire/contracts";
import type { ComposerMentionRange } from "./composer-mentions.js";
import type { mentionSpans, mentionStandsAlone } from "./group-mentions.js";

/** Longer than any name the picker shows: a longer stretch is not a picked name. */
const PICKED_NAME_MAX_LENGTH = 256;

type Person = Extract<MentionTargetInput, { kind: "person" }>;
const isPerson = (mention: MentionTargetInput): mention is Person =>
  typeof mention !== "string" && mention.kind === "person";

/**
 * The text without the `@` of every stretch that belongs to a person picked from the list, so it
 * is not read again as a bot ("@Giulia Prova" with "Giulia" picked, "@Giulia @Beta" as one name)
 * or as the word for everyone. The app says where the picked names stand, and a rename since then
 * changes nothing. A range that cannot be a picked name is ignored. Without a usable range, every
 * stretch that reads as the person's name counts. Any other mention stays, "@everyone" next to a
 * person called "Everyone" too. A bot picked from the list is woken by its id, never by the text.
 */
export function withoutSelectedPeople(
  input: {
    text: string;
    people?: readonly { id: string; name: string }[];
    explicitPeople?: readonly string[];
    mentions?: readonly MentionTargetInput[];
  },
  read: { mentionSpans: typeof mentionSpans; mentionStandsAlone: typeof mentionStandsAlone },
): string {
  const { text } = input;
  // Same length, and still no gap before the next word.
  const rest = text.split("");
  const cover = ({ start, end }: ComposerMentionRange) => {
    for (let index = start; index < end; index++) if (rest[index] === "@") rest[index] = "•";
  };
  const isPickedName = ({ start, end }: ComposerMentionRange) =>
    Number.isInteger(start) &&
    Number.isInteger(end) &&
    start >= 0 &&
    end > start + 1 &&
    end <= text.length &&
    end - start <= PICKED_NAME_MAX_LENGTH &&
    text[start] === "@" &&
    !/[\r\n]/.test(text.slice(start, end)) &&
    read.mentionStandsAlone(text, start, end);

  const names: string[] = [];
  for (const person of input.people ?? []) {
    if (!input.explicitPeople?.includes(person.id)) continue;
    const picks = (input.mentions ?? []).filter(isPerson).filter(({ id }) => id === person.id);
    const ranges = picks.map((pick) => (pick.ranges ?? []).filter(isPickedName));
    for (const range of ranges.flat()) cover(range);
    // Messages joined from the queue can carry one pick with its place and one without.
    if (!ranges.length || ranges.some((found) => !found.length)) names.push(person.name.trim());
  }
  for (const span of read.mentionSpans(rest.join(""), names)) {
    if (span.name.toLowerCase() === "everyone" && !names.includes(span.name)) continue;
    cover(span);
  }
  return rest.join("");
}

type Placed = string | { kind: string; ranges?: readonly ComposerMentionRange[] };
type PlacedPerson = Extract<Placed, { kind: string }>;

/**
 * Applies `change` to the words of a message and moves the picked people's ranges with them, so
 * the two never part. `change` may add, remove or trim text around the picked names, never by
 * what those names say: it also runs on a copy where filler of the same length marks each one.
 * A name it takes out loses its range.
 */
export function changeText<Mention extends Placed>(
  before: string,
  mentions: readonly Mention[],
  change: (text: string) => string,
): { text: string; mentions: Mention[] } {
  const text = change(before);
  const picked = mentions.filter(
    (mention): mention is Mention & PlacedPerson =>
      typeof mention !== "string" && mention.kind === "person",
  );
  const places = picked
    .flatMap((mention) => (mention.ranges ?? []).map((range) => ({ mention, ...range })))
    .sort((a, b) => a.start - b.start);
  if (!places.length) return { text, mentions: [...mentions] };
  // A private-use character the message does not have: no name, space or `@`.
  let code = 0xe000;
  while (text.includes(String.fromCharCode(code))) code++;
  const filler = (length: number) => String.fromCharCode(code).repeat(length);
  let marked = before;
  for (const { start, end } of places)
    marked = marked.slice(0, start) + filler(end - start) + marked.slice(end);
  marked = change(marked);
  const moved = new Map<Placed, ComposerMentionRange[]>();
  let from = 0;
  for (const { mention, start, end } of places) {
    const at = marked.indexOf(filler(end - start), from);
    if (at < 0) continue;
    from = at + end - start;
    if (text.slice(at, from) === before.slice(start, end))
      moved.set(mention, [...(moved.get(mention) ?? []), { start: at, end: from }]);
  }
  return {
    text,
    mentions: mentions.map((mention) =>
      picked.some((person) => person === mention)
        ? ({ ...(mention as PlacedPerson), ranges: moved.get(mention) } as Mention)
        : mention,
    ),
  };
}

/**
 * What web and phone send, at once or to the queue: the plan's words as `write` puts them, which
 * names the open page, with the mentions that belong to exactly that text. Nothing may change the
 * text after this.
 */
export function finalSend<Written extends { text: string }>(
  plan: { trimmed: string; mentionPayload: readonly MentionTargetInput[] },
  write: (text: string) => Written,
): Written & { mentions: MentionTargetInput[] } {
  return {
    ...write(plan.trimmed),
    ...changeText(plan.trimmed, plan.mentionPayload, (text) => write(text).text.trim()),
  };
}

function withRanges(
  mentions: readonly MentionTargetInput[],
  move: (ranges: ComposerMentionRange[]) => ComposerMentionRange[],
): MentionTargetInput[] {
  return mentions.map((mention) => {
    if (!isPerson(mention) || !mention.ranges) return mention;
    const { ranges, ...person } = mention;
    const moved = move(ranges);
    return moved.length ? { ...person, ranges: moved } : person;
  });
}

/** The mentions of a message whose text now starts `by` characters further into a longer one. */
export function selectedPeopleMovedBy(mentions: readonly MentionTargetInput[], by: number) {
  return withRanges(mentions, (ranges) =>
    ranges.map(({ start, end }) => ({ start: start + by, end: end + by })),
  );
}

/**
 * The mentions of a waiting message after its text was edited. A picked name the edit left alone
 * keeps its place, one inside the edited part is looked for there again, in order, and one that is
 * gone loses it.
 */
export function selectedPeopleAfterEdit(
  mentions: readonly MentionTargetInput[],
  before: string,
  after: string,
) {
  const shorter = Math.min(before.length, after.length);
  let head = 0;
  while (head < shorter && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < shorter - head && before.at(-1 - tail) === after.at(-1 - tail)) tail++;
  const by = after.length - before.length;
  return withRanges(mentions, (ranges) => {
    let from = 0;
    return [...ranges]
      .sort((a, b) => a.start - b.start)
      .flatMap(({ start, end }) => {
        let at = end <= head ? start : start + by;
        if (end > head && start < before.length - tail) {
          // Only where the edit reached: the names around it already have their own places.
          at = after.indexOf(before.slice(start, end), Math.max(from, head - (end - start) + 1));
          if (at < 0 || at >= after.length - tail) return [];
        }
        from = at + end - start;
        return [{ start: at, end: from }];
      });
  });
}
