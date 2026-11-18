import type {
  ComposerMention,
  ComposerMentionRange,
  toThreadMentionPayload,
} from "./composer/composer-mentions.js";

export type MentionPickerPerson = {
  userId: string;
  name: string;
  image: string | null;
  email?: string;
};
export type PersonMention = { kind: "user"; id: string; ranges?: ComposerMentionRange[] };

export function personMentionOptions(
  people: readonly MentionPickerPerson[],
  currentUserId?: string,
): ComposerMention[] {
  return people
    .filter((person) => person.userId !== currentUserId)
    .map((person) => ({
      kind: "user",
      id: person.userId,
      name: person.name.trim(),
      image: person.image,
    }));
}

/** Keep occurrence identity through action-token removal and whitespace normalization. */
export function preparePersonMentions(
  text: string,
  mentions: readonly ComposerMention[],
  clean: (text: string) => string,
) {
  const occurrences = mentions
    .filter((mention) => mention.kind === "user")
    .flatMap((mention) =>
      (mention.ranges ?? [])
        .filter((range) => text.slice(range.start, range.end) === `@${mention.name}`)
        .map((range) => ({ ...range, mention })),
    )
    .sort((a, b) => a.start - b.start);
  let masked = text;
  let codepoint = 0xe000;
  const markers = occurrences.map((occurrence) => {
    while (text.includes(String.fromCharCode(codepoint))) codepoint++;
    return {
      ...occurrence,
      marker: String.fromCharCode(codepoint++).repeat(occurrence.end - occurrence.start),
    };
  });
  for (const occurrence of [...markers].reverse())
    masked = masked.slice(0, occurrence.start) + occurrence.marker + masked.slice(occurrence.end);
  let cleaned = clean(masked);
  const ranges = new Map<string, ComposerMentionRange[]>();
  for (const occurrence of markers) {
    const start = cleaned.indexOf(occurrence.marker);
    if (start < 0) continue;
    const token = text.slice(occurrence.start, occurrence.end);
    cleaned = cleaned.slice(0, start) + token + cleaned.slice(start + occurrence.marker.length);
    ranges.set(occurrence.mention.id, [
      ...(ranges.get(occurrence.mention.id) ?? []),
      { start, end: start + token.length },
    ]);
  }
  return {
    text: cleaned,
    mentions: mentions.map((mention) =>
      mention.kind === "user" ? { ...mention, ranges: ranges.get(mention.id) ?? [] } : mention,
    ),
  };
}

/** Person chips must not accidentally wake an agent with the same visible name. */
export function withoutPersonMentionText(
  text: string,
  mentions: readonly (string | { kind: string; ranges?: ComposerMentionRange[] })[] = [],
) {
  const people = mentions.filter(
    (mention): mention is PersonMention => typeof mention !== "string" && mention.kind === "user",
  );
  let result = text;
  for (const range of people
    .flatMap((person) => person.ranges ?? [])
    .sort((a, b) => b.start - a.start)) {
    if (range.start >= 0 && range.end <= text.length && range.end > range.start)
      result =
        result.slice(0, range.start) +
        " ".repeat(range.end - range.start) +
        result.slice(range.end);
  }
  return result;
}

/** The page composer may add a link before the original draft, without changing its contents. */
export function personMentionsWithPrefix(
  mentions: readonly ReturnType<typeof toThreadMentionPayload>[number][],
  original: string,
  sent: string,
): ReturnType<typeof toThreadMentionPayload> {
  const offset = sent.endsWith(original) ? sent.length - original.length : 0;
  return mentions.map((mention) =>
    typeof mention !== "string" && mention.kind === "user" && mention.ranges
      ? {
          ...mention,
          ranges: mention.ranges.map((range) => ({
            start: range.start + offset,
            end: range.end + offset,
          })),
        }
      : mention,
  );
}

export type ThreadMentionPayload =
  | string
  | PersonMention
  | { kind: "bot" | "group" | "routine" | "connector"; id: string };

/** Only a message addressed exclusively to people may skip group agent dispatch. */
export function onlyPersonMentions(
  input: { mentions?: readonly ThreadMentionPayload[]; routineIds?: readonly string[] },
  named: boolean,
  replied?: string,
) {
  return (
    !named &&
    !replied &&
    !input.routineIds?.length &&
    Boolean(input.mentions?.length) &&
    input.mentions!.every((mention) => typeof mention !== "string" && mention.kind === "user")
  );
}

/** Append people after all existing entries; show email only where a display name is ambiguous. */
export function withPersonMentionOptions(
  targets: ComposerMention[],
  people: readonly MentionPickerPerson[],
  currentUserId?: string,
) {
  const options = personMentionOptions(people, currentUserId);
  const names = [...targets.filter((target) => target.kind === "bot"), ...options].map((option) =>
    option.name.toLocaleLowerCase(),
  );
  const emails = new Map(people.map((person) => [person.userId, person.email]));
  for (const option of options)
    if (names.filter((name) => name === option.name.toLocaleLowerCase()).length > 1)
      option.subtitle = emails.get(option.id);
  return [...targets, ...options];
}

/**
 * Preserve the upstream ten-result budget and reserve a separate, bounded people section. Once
 * something is typed after `@` the people who match come first: a typed name is most often a person.
 */
export function personMentionPickerOptions(
  targets: readonly ComposerMention[],
  query: string,
  peopleFirst = false,
) {
  const matches = targets.filter((target) => !query || target.name.toLowerCase().startsWith(query));
  const others = matches.filter((target) => target.kind !== "user").slice(0, 10);
  const people = matches.filter((target) => target.kind === "user").slice(0, 5);
  return peopleFirst ? [...people, ...others] : [...others, ...people];
}
