import type {
  ComposerMention,
  ComposerMentionRange,
  toThreadMentionPayload,
} from "./composer-mentions.js";

export type MentionPickerPerson = { userId: string; name: string; image: string | null };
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
  if (people.some((person) => !person.ranges?.length)) return people.length ? "" : text;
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

/** A scrollable list keeps people reachable beyond the upstream ten-agent cutoff. */
export function personAwareMentionOptions(
  targets: readonly ComposerMention[],
  query: string,
): ComposerMention[] {
  const filtered = targets.filter(
    (target) => !query || target.name.toLowerCase().startsWith(query),
  );
  return filtered.some((target) => target.kind === "user") ? filtered : filtered.slice(0, 10);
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
