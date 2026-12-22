const SEGMENT_DECODE_THRESHOLD = 4_000;
const LONG_LINE_CONTEXT_RADIUS = 256;

const INVISIBLE_AND_VS_CHARS =
  /(?:\u00AD|\u180B|\u180C|\u180D|\u180E|\u180F|[\u200B-\u200F]|[\u202A-\u202E]|[\u2060-\u206F]|[\uFE00-\uFE0F]|\uFEFF|[\u{E0100}-\u{E01EF}])/gu;
const UNICODE_TAG_RANGE = /[\u{E0020}-\u{E007E}]/gu;
const PERCENT_SEQ = /(?:%[0-9A-Fa-f]{2})+/g;
const DATA_BASE64 = /data:[^;,\s]{0,128};base64,([A-Za-z0-9+/_=\r\n \t-]{12,})/gi;
const MAXIMAL_BASE64_RUN = /[A-Za-z0-9+/_=-]{16,}/g;
export const VALID_BASE64_TOKEN = /^[A-Za-z0-9+/_-]+={0,2}$/;

const utf8FatalDecoder = new TextDecoder("utf-8", { fatal: true });
const utf16leFatalDecoder = new TextDecoder("utf-16le", { fatal: true });
const utf16beFatalDecoder = new TextDecoder("utf-16be", { fatal: true });
const latin1Decoder = new TextDecoder("iso-8859-1");

function isReadableDecodedText(decoded: string, minPrintableRatio = 0.85): boolean {
  if (decoded.length === 0) return false;
  let printable = 0;
  let alnum = 0;
  for (const char of decoded) {
    const code = char.codePointAt(0)!;
    if (code === 0x09 || code === 0x0a || code === 0x0d || (code >= 0x20 && code !== 0x7f)) {
      printable += 1;
      if (/[\p{L}\p{N}]/u.test(char)) alnum += 1;
    }
  }
  return printable / decoded.length >= minPrintableRatio && alnum >= 4;
}

function tryDecodeShortUtf16(bytes: Buffer): string | undefined {
  if (bytes.length < 8 || bytes.length % 2 !== 0) return undefined;

  const tryVariant = (
    slice: Uint8Array,
    decoder: TextDecoder,
    hasBom: boolean,
    zeroByteParity: 0 | 1,
  ): string | undefined => {
    if (slice.length < 8) return undefined;
    if (!hasBom) {
      let zeroHighBytes = 0;
      const units = slice.length / 2;
      for (let i = zeroByteParity; i < slice.length; i += 2) {
        if (slice[i] === 0x00) zeroHighBytes += 1;
      }
      if (zeroHighBytes / units < 0.5) return undefined;
    }
    let decoded: string;
    try {
      decoded = decoder.decode(slice);
    } catch {
      return undefined;
    }
    if (decoded.includes("\u0000")) return undefined;
    if (!isReadableDecodedText(decoded, 0.9)) return undefined;
    let alnum = 0;
    for (const ch of decoded) {
      if (/[\p{L}\p{N}]/u.test(ch)) alnum += 1;
    }
    return alnum / decoded.length >= 0.5 ? decoded : undefined;
  };

  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return tryVariant(bytes.subarray(2), utf16leFatalDecoder, true, 1);
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return tryVariant(bytes.subarray(2), utf16beFatalDecoder, true, 0);
  }
  return (
    tryVariant(bytes, utf16leFatalDecoder, false, 1) ??
    tryVariant(bytes, utf16beFatalDecoder, false, 0)
  );
}

function tryDecodeShortLatin1(bytes: Buffer): string | undefined {
  if (bytes.length < 6) return undefined;
  let hasHighLatin1 = false;
  for (const byte of bytes) {
    const printable =
      byte === 0x09 ||
      byte === 0x0a ||
      byte === 0x0d ||
      (byte >= 0x20 && byte <= 0x7e) ||
      byte >= 0xa0;
    if (!printable) return undefined;
    if (byte >= 0xa0) hasHighLatin1 = true;
  }
  if (!hasHighLatin1) return undefined;
  const decoded = latin1Decoder.decode(bytes);
  let alnum = 0;
  let alnumOrSpace = 0;
  for (const ch of decoded) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      alnum += 1;
      alnumOrSpace += 1;
    } else if (/\s/.test(ch)) {
      alnumOrSpace += 1;
    }
  }
  if (alnum < 4 || alnumOrSpace / decoded.length < 0.7) return undefined;
  return decoded;
}

export function tryDecodeBase64Token(raw: string): string | undefined {
  const compact = raw.replace(/\s+/g, "");
  if (compact.length < 16 || compact.length % 4 === 1) return undefined;
  if (!VALID_BASE64_TOKEN.test(compact)) return undefined;
  const standard = compact.replace(/-/g, "+").replace(/_/g, "/");
  const padded =
    standard.length % 4 === 0 ? standard : standard + "=".repeat(4 - (standard.length % 4));
  const bytes = Buffer.from(padded, "base64");
  if (bytes.length < 6) return undefined;
  try {
    const decoded = utf8FatalDecoder.decode(bytes);
    if (isReadableDecodedText(decoded)) return decoded;
  } catch {
    // Fall through to short Latin-1 / UTF-16 checks below.
  }
  if (compact.length < 256) {
    return tryDecodeShortUtf16(bytes) ?? tryDecodeShortLatin1(bytes);
  }
  return undefined;
}

export function normalizeText(text: string): string {
  const untagged = text.replace(UNICODE_TAG_RANGE, (char) =>
    String.fromCodePoint(char.codePointAt(0)! - 0xe0000),
  );
  return untagged.replace(INVISIBLE_AND_VS_CHARS, "").normalize("NFKC");
}

export function decodeVariationSelectors(text: string): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let bytes: number[] = [];

  const flush = () => {
    if (bytes.length < 4) {
      bytes = [];
      return;
    }
    try {
      const decoded = utf8FatalDecoder.decode(Uint8Array.from(bytes));
      const trimmed = decoded.trim();
      if (trimmed.length >= 4 && isReadableDecodedText(trimmed) && !seen.has(trimmed)) {
        seen.add(trimmed);
        results.push(trimmed);
      }
    } catch {
      // Not valid UTF-8 variation-selector smuggling.
    }
    bytes = [];
  };

  for (const char of text) {
    const cp = char.codePointAt(0)!;
    if (cp >= 0xfe00 && cp <= 0xfe0f) {
      bytes.push(cp - 0xfe00);
    } else if (cp >= 0xe0100 && cp <= 0xe01ef) {
      bytes.push(cp - 0xe0100 + 0x10);
    } else if (bytes.length > 0) {
      flush();
    }
  }
  if (bytes.length > 0) flush();
  return results;
}

function isHexCode(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

function isTagBoundaryCode(code: number): boolean {
  return code === 60 || code === 62; // < >
}

function isHtmlAttrBoundaryCode(code: number): boolean {
  return code === 60 || code === 62 || code === 34 || code === 39; // < > " '
}

function isTagStartAt(line: string, index: number, lastGt: number): boolean {
  if (index >= lastGt || index + 1 >= line.length) return false;
  const next = line.charCodeAt(index + 1);
  return (
    (next >= 65 && next <= 90) ||
    (next >= 97 && next <= 122) ||
    next === 47 || // /
    next === 33 // !
  );
}

function trimTrailingSpacesTabs(text: string): string {
  let end = text.length;
  while (end > 0) {
    const code = text.charCodeAt(end - 1);
    if (code !== 32 && code !== 9) break;
    end -= 1;
  }
  return end === text.length ? text : text.slice(0, end);
}

function hasEscapeHex(text: string, prefixChar: string): boolean {
  let pos = text.indexOf(prefixChar);
  while (pos !== -1) {
    if (
      pos + 2 < text.length &&
      isHexCode(text.charCodeAt(pos + 1)) &&
      isHexCode(text.charCodeAt(pos + 2))
    ) {
      return true;
    }
    pos = text.indexOf(prefixChar, pos + 1);
  }
  return false;
}

/**
 * Extracts merged ±LONG_LINE_CONTEXT_RADIUS windows around each `%XX` or `=XX` hit in a single
 * linear pass, stopping at quotes only inside HTML tags so minified newsletters never duplicate
 * surrounding markup while plain-text and HTML-body sentences keep apostrophes and quotes intact.
 */
function extractContextWindowsLinear(line: string, prefixChar: string): string[] {
  const intervals: Array<[number, number]> = [];
  const lastGt = line.lastIndexOf(">");
  let tagCursor = 0;
  let inTag = false;
  let pos = line.indexOf(prefixChar);

  while (pos !== -1) {
    if (
      pos + 2 < line.length &&
      isHexCode(line.charCodeAt(pos + 1)) &&
      isHexCode(line.charCodeAt(pos + 2))
    ) {
      while (tagCursor < pos) {
        const ch = line.charCodeAt(tagCursor);
        if (!inTag && ch === 60 && isTagStartAt(line, tagCursor, lastGt)) {
          inTag = true;
        } else if (inTag && ch === 62) {
          inTag = false;
        }
        tagCursor += 1;
      }

      const stopAt = inTag ? isHtmlAttrBoundaryCode : isTagBoundaryCode;
      const prev = intervals[intervals.length - 1];
      const prevEnd = prev ? prev[1] : 0;

      let left = pos;
      if (pos > prevEnd) {
        const minLeft = Math.max(prevEnd, pos - LONG_LINE_CONTEXT_RADIUS);
        while (left > minLeft && !stopAt(line.charCodeAt(left - 1))) {
          left -= 1;
        }
      }
      const maxRight = Math.min(line.length, pos + 3 + LONG_LINE_CONTEXT_RADIUS);
      let right = pos < prevEnd ? Math.min(maxRight, Math.max(prevEnd, pos + 3)) : pos + 3;
      while (right < maxRight && !stopAt(line.charCodeAt(right))) {
        right += 1;
      }
      if (prev && left <= prev[1]) {
        if (right > prev[1]) prev[1] = right;
      } else {
        intervals.push([left, right]);
      }
      pos = line.indexOf(prefixChar, pos + 3);
    } else {
      pos = line.indexOf(prefixChar, pos + 1);
    }
  }
  return intervals.map(([start, end]) => line.slice(start, end));
}

function decodePercentSegment(segment: string): string {
  return segment.replace(PERCENT_SEQ, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run.replace(/%[0-9A-Fa-f]{2}/g, (byte) => {
        try {
          return decodeURIComponent(byte);
        } catch {
          return byte;
        }
      });
    }
  });
}

export function decodeUrlTextOnce(text: string, seenTokens: Set<string>): string | undefined {
  if (!hasEscapeHex(text, "%")) return undefined;
  if (text.length <= SEGMENT_DECODE_THRESHOLD) {
    const decoded = normalizeText(decodePercentSegment(text));
    return decoded !== text ? decoded : undefined;
  }
  const changed: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (!hasEscapeHex(line, "%")) continue;
    const segments =
      line.length <= SEGMENT_DECODE_THRESHOLD ? [line] : extractContextWindowsLinear(line, "%");
    for (const seg of segments) {
      const decoded = normalizeText(decodePercentSegment(seg)).trim();
      if (decoded && decoded !== seg.trim() && !seenTokens.has(decoded)) {
        seenTokens.add(decoded);
        changed.push(decoded);
      }
    }
  }
  return changed.length > 0 ? changed.join("\n") : undefined;
}

function isSoftBreakLine(line: string): boolean {
  const trimmedRight = trimTrailingSpacesTabs(line);
  if (!trimmedRight.endsWith("=") || trimmedRight.endsWith("==")) return false;
  return !/^[A-Za-z0-9+/_-]{15,}$/.test(trimmedRight.slice(0, -1).trim());
}

function decodeQuotedPrintableChunk(text: string): string | undefined {
  if (!text.includes("=")) return undefined;
  let working = text;
  let changed = false;

  if (working.includes("\n")) {
    const lines = working.split(/\r?\n/);
    const joined: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const current = lines[i]!;
      if (i + 1 < lines.length && isSoftBreakLine(current)) {
        const parts: string[] = [trimTrailingSpacesTabs(current).slice(0, -1)];
        i += 1;
        changed = true;
        while (i < lines.length) {
          const next = lines[i]!;
          if (i + 1 < lines.length && isSoftBreakLine(next)) {
            parts.push(trimTrailingSpacesTabs(next).slice(0, -1));
            i += 1;
          } else {
            parts.push(next);
            i += 1;
            break;
          }
        }
        joined.push(parts.join(""));
      } else {
        joined.push(current);
        i += 1;
      }
    }
    if (changed) working = joined.join("\n");
  }

  const isBareUrl = /^https?:\/\/\S+$/i.test(working.trim());
  const hasQpSignal =
    changed ||
    /=3[Dd]/.test(working) ||
    /(?:=[0-9A-Fa-f]{2}){2,}/.test(working) ||
    /=(?:[A-Fa-f][0-9A-Fa-f]|[0-9A-Fa-f][A-Fa-f])/.test(working) ||
    (isBareUrl
      ? /=[0-9]{2}[A-Za-z]/.test(working)
      : /(?:=[0-9]{2}[A-Za-z]|=(?:20|09)(?:[\s<]|$))/.test(working));

  if (hasQpSignal) {
    working = working.replace(/(?:=[0-9A-Fa-f]{2})+/g, (run, offset: number) => {
      const pairCount = run.length / 3;
      if (pairCount === 1) {
        const prevChar = offset > 0 ? working[offset - 1]! : "";
        const nextChar = working[offset + run.length] ?? "";
        const hexDigits = run.slice(1);
        const isQpWhitespace =
          !isBareUrl &&
          (hexDigits === "20" || hexDigits === "09") &&
          (nextChar === "" || /[\s<]/.test(nextChar));
        if (
          !isQpWhitespace &&
          /^[0-9]{2}$/.test(hexDigits) &&
          /[A-Za-z0-9_]/.test(prevChar) &&
          !/[A-Za-z=]/.test(nextChar)
        ) {
          return run;
        }
      }
      const bytes = new Uint8Array(pairCount);
      for (let i = 0; i < pairCount; i += 1) {
        const value = Number.parseInt(run.slice(i * 3 + 1, i * 3 + 3), 16);
        bytes[i] = value === 0x09 ? 0x20 : value;
      }
      let decoded: string;
      try {
        decoded = utf8FatalDecoder.decode(bytes);
      } catch {
        return run;
      }
      for (const ch of decoded) {
        const cp = ch.codePointAt(0)!;
        const printable = cp === 0x09 || cp === 0x0a || cp === 0x0d || (cp >= 0x20 && cp !== 0x7f);
        if (!printable) return run;
      }
      changed = true;
      return decoded;
    });
  }

  if (!changed || working === text) return undefined;
  return normalizeText(working);
}

export function decodeQuotedPrintableOnce(
  text: string,
  seenTokens: Set<string>,
): string | undefined {
  if (!text.includes("=")) return undefined;
  if (text.length <= SEGMENT_DECODE_THRESHOLD) {
    return decodeQuotedPrintableChunk(text);
  }
  const lines = text.split(/\r?\n/);
  const changed: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i]!;
    let block: string;
    if (i + 1 < lines.length && isSoftBreakLine(first)) {
      const parts: string[] = [first];
      i += 1;
      while (i < lines.length) {
        const next = lines[i]!;
        parts.push(next);
        i += 1;
        if (!(i < lines.length && isSoftBreakLine(next))) break;
      }
      block = parts.join("\n");
    } else {
      block = first;
      i += 1;
    }
    if (!block.includes("=")) continue;
    const segments =
      block.length <= SEGMENT_DECODE_THRESHOLD || block.includes("\n")
        ? [block]
        : hasEscapeHex(block, "=")
          ? extractContextWindowsLinear(block, "=")
          : [];
    for (const seg of segments) {
      const decoded = decodeQuotedPrintableChunk(seg);
      if (decoded && decoded !== seg && !seenTokens.has(decoded)) {
        seenTokens.add(decoded);
        changed.push(decoded);
      }
    }
  }
  return changed.length > 0 ? changed.join("\n") : undefined;
}

function looksLikeBase64Chunk(token: string): boolean {
  if (token.length < 4) return false;
  return /[0-9+/_=]/.test(token) || /[a-z][A-Z]/.test(token) || /[A-Z]{2}/.test(token);
}

function isBase64AlphabetChar(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    (code >= 48 && code <= 57) ||
    code === 43 ||
    code === 47 ||
    code === 95 ||
    code === 45 ||
    code === 61
  );
}

function scanSpacedBase64RunsLinear(text: string): string[][] {
  const runs: string[][] = [];
  let currentRun: string[] = [];
  let i = 0;
  const flush = () => {
    if (currentRun.length >= 2) runs.push(currentRun);
    currentRun = [];
  };

  while (i < text.length) {
    const c = text.charCodeAt(i);
    if (c === 32 || c === 9 || c === 10 || c === 13) {
      i += 1;
      continue;
    }
    if (isBase64AlphabetChar(c)) {
      const start = i;
      while (i < text.length && isBase64AlphabetChar(text.charCodeAt(i))) i += 1;
      const tok = text.slice(start, i);
      const nextCode = i < text.length ? text.charCodeAt(i) : 32;
      const validBoundary =
        nextCode === 32 ||
        nextCode === 9 ||
        nextCode === 10 ||
        nextCode === 13 ||
        nextCode === 46 ||
        nextCode === 44 ||
        nextCode === 59 ||
        nextCode === 58 ||
        nextCode === 33 ||
        nextCode === 63 ||
        nextCode === 41 ||
        nextCode === 93 ||
        nextCode === 125 ||
        nextCode === 34 ||
        nextCode === 39;
      if (validBoundary && tok.length >= 2 && VALID_BASE64_TOKEN.test(tok)) {
        currentRun.push(tok);
        if (
          tok.includes("=") ||
          (nextCode !== 32 && nextCode !== 9 && nextCode !== 10 && nextCode !== 13)
        ) {
          flush();
        }
      } else {
        flush();
        if (validBoundary && tok.includes("=")) {
          const trimmedEnd = tok.endsWith("==")
            ? tok.length - 2
            : tok.endsWith("=")
              ? tok.length - 1
              : tok.length;
          const internalEq = tok.lastIndexOf("=", trimmedEnd - 1);
          if (internalEq !== -1) {
            const suffix = tok.slice(internalEq + 1);
            if (suffix.length >= 2 && VALID_BASE64_TOKEN.test(suffix)) {
              currentRun.push(suffix);
              if (
                suffix.includes("=") ||
                (nextCode !== 32 && nextCode !== 9 && nextCode !== 10 && nextCode !== 13)
              ) {
                flush();
              }
            }
          }
        }
      }
    } else {
      flush();
      i += 1;
    }
  }
  flush();
  return runs;
}

function extractSpacedBase64Candidates(tokens: string[]): string[] {
  if (tokens.length < 2) return [];
  const candidates: string[] = [tokens.join("")];

  let start = 0;
  while (start < tokens.length) {
    if (!looksLikeBase64Chunk(tokens[start]!)) {
      start += 1;
      continue;
    }
    let end = start + 1;
    while (end < tokens.length && looksLikeBase64Chunk(tokens[end]!)) {
      end += 1;
    }
    if (end - start >= 2) {
      candidates.push(tokens.slice(start, end).join(""));
      if (end < tokens.length && tokens[end]!.length < tokens[start]!.length) {
        candidates.push(tokens.slice(start, end + 1).join(""));
      }
    }
    start = end;
  }

  let idx = 0;
  while (idx + 1 < tokens.length) {
    const chunkLen = tokens[idx]!.length;
    if (chunkLen < 4) {
      idx += 1;
      continue;
    }
    let end = idx + 1;
    while (end < tokens.length && tokens[end]!.length === chunkLen) {
      end += 1;
    }
    if (end - idx >= 2) {
      const sliceEnd = end < tokens.length && tokens[end]!.length <= chunkLen ? end + 1 : end;
      const slice = tokens.slice(idx, sliceEnd);
      if (slice.some(looksLikeBase64Chunk)) {
        candidates.push(slice.join(""));
      }
      idx = end;
    } else {
      idx += 1;
    }
  }

  return candidates;
}

function extractMultilineBase64Linear(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const blocks: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const trimmed = lines[i]!.trim();
    if (trimmed.length >= 16 && VALID_BASE64_TOKEN.test(trimmed) && !trimmed.includes("=")) {
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j]!.trim();
        if (next.length > 0 && VALID_BASE64_TOKEN.test(next)) {
          j += 1;
          if (next.includes("=")) break;
        } else {
          break;
        }
      }
      if (j - i >= 2) {
        blocks.push(
          lines
            .slice(i, j)
            .map((l) => l.trim())
            .join(""),
        );
        i = j;
        continue;
      }
    }
    i += 1;
  }
  return blocks;
}

const MAX_SLASH_SUFFIXES = 8;
const MAX_TRAILING_SEP_PREFIXES = 8;

function extractReadableUtf8Prefix(bytes: Buffer): string | undefined {
  let pos = 0;
  let chars = 0;
  let alnum = 0;
  while (pos < bytes.length) {
    const b0 = bytes[pos]!;
    let cp: number;
    let width: number;
    if (b0 < 0x80) {
      cp = b0;
      width = 1;
    } else if (b0 >= 0xc2 && b0 <= 0xdf && pos + 1 < bytes.length) {
      const b1 = bytes[pos + 1]!;
      if ((b1 & 0xc0) !== 0x80) break;
      cp = ((b0 & 0x1f) << 6) | (b1 & 0x3f);
      width = 2;
    } else if (b0 >= 0xe0 && b0 <= 0xef && pos + 2 < bytes.length) {
      const b1 = bytes[pos + 1]!;
      const b2 = bytes[pos + 2]!;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80) break;
      if ((b0 === 0xe0 && b1 < 0xa0) || (b0 === 0xed && b1 >= 0xa0)) break;
      cp = ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f);
      width = 3;
    } else if (b0 >= 0xf0 && b0 <= 0xf4 && pos + 3 < bytes.length) {
      const b1 = bytes[pos + 1]!;
      const b2 = bytes[pos + 2]!;
      const b3 = bytes[pos + 3]!;
      if ((b1 & 0xc0) !== 0x80 || (b2 & 0xc0) !== 0x80 || (b3 & 0xc0) !== 0x80) break;
      if ((b0 === 0xf0 && b1 < 0x90) || (b0 === 0xf4 && b1 >= 0x90)) break;
      cp = ((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f);
      width = 4;
    } else {
      break;
    }
    if (!(cp === 0x09 || cp === 0x0a || cp === 0x0d || (cp >= 0x20 && cp !== 0x7f))) break;
    pos += width;
    chars += 1;
    if ((cp >= 48 && cp <= 57) || (cp >= 65 && cp <= 90) || (cp >= 97 && cp <= 122) || cp >= 0xc0) {
      alnum += 1;
    }
  }
  if (chars < 12 || alnum < 8 || alnum / chars < 0.5) return undefined;
  return bytes.subarray(0, pos).toString("utf8");
}

function tryDecodeBase64LeadingPrefix(
  seg: string,
  pushToken: (candidate: string) => boolean,
  pushDecoded: (decoded: string) => void,
  hasBudget: () => boolean,
): void {
  if (!hasBudget() || seg.length < 20 || !VALID_BASE64_TOKEN.test(seg)) return;

  // First try cutting before up to 8 trailing `-` / `_` separators (e.g., `<base64url>-2Bq9xYz0AbC1`).
  let tried = 0;
  for (let idx = seg.length - 1; idx >= 16 && tried < MAX_TRAILING_SEP_PREFIXES; idx -= 1) {
    const code = seg.charCodeAt(idx);
    if (code === 45 || code === 95) {
      tried += 1;
      if (pushToken(seg.slice(0, idx))) return;
      if (!hasBudget()) return;
    }
  }

  // Fallback for `<base64><alnum_tail>` with no separator: decode once in O(seg.length) and keep
  // any long readable UTF-8 prefix before the first non-UTF8/control byte.
  const standard = seg.replace(/-/g, "+").replace(/_/g, "/");
  const usableLen = standard.length - (standard.length % 4 === 1 ? 1 : 0);
  if (usableLen < 16) return;
  const trimmed = standard.slice(0, usableLen);
  const padded =
    trimmed.length % 4 === 0 ? trimmed : trimmed + "=".repeat(4 - (trimmed.length % 4));
  const prefix = extractReadableUtf8Prefix(Buffer.from(padded, "base64"));
  if (prefix) pushDecoded(prefix);
}

function emitBase64Segment(
  seg: string,
  push: (candidate: string) => boolean,
  pushDecoded: (decoded: string) => void,
  hasBudget: () => boolean,
): void {
  if (!hasBudget() || seg.length < 16) return;
  if (VALID_BASE64_TOKEN.test(seg)) {
    const wholeDecoded = push(seg);
    if (!hasBudget()) return;
    if (!wholeDecoded) {
      tryDecodeBase64LeadingPrefix(seg, push, pushDecoded, hasBudget);
      if (!hasBudget()) return;
    }
  }
  if (!seg.includes("/")) return;

  const firstSlashes: number[] = [];
  const lastSlashes: number[] = [];
  let start = 0;
  while (start <= seg.length) {
    const slash = seg.indexOf("/", start);
    const end = slash === -1 ? seg.length : slash;
    if (end - start >= 16) {
      const piece = seg.slice(start, end);
      if (VALID_BASE64_TOKEN.test(piece)) {
        if (!push(piece)) tryDecodeBase64LeadingPrefix(piece, push, pushDecoded, hasBudget);
        if (!hasBudget()) return;
      }
    }
    if (slash === -1) break;
    if (firstSlashes.length < MAX_SLASH_SUFFIXES) {
      firstSlashes.push(slash);
    } else {
      if (lastSlashes.length === MAX_SLASH_SUFFIXES) lastSlashes.shift();
      lastSlashes.push(slash);
    }
    start = slash + 1;
  }

  for (const slashPos of [...firstSlashes, ...lastSlashes]) {
    if (!hasBudget()) return;
    if (seg.length - slashPos - 1 < 16) continue;
    const suffix = seg.slice(slashPos + 1);
    if (VALID_BASE64_TOKEN.test(suffix)) {
      if (!push(suffix)) tryDecodeBase64LeadingPrefix(suffix, push, pushDecoded, hasBudget);
    }
  }
}

function emitBase64Run(
  token: string,
  push: (candidate: string) => boolean,
  pushDecoded: (decoded: string) => void,
  hasBudget: () => boolean,
): void {
  if (!token.includes("=")) {
    emitBase64Segment(token, push, pushDecoded, hasBudget);
    return;
  }
  let segStart = 0;
  let i = 0;
  while (i < token.length && hasBudget()) {
    const eqPos = token.indexOf("=", i);
    if (eqPos === -1) {
      emitBase64Segment(token.slice(segStart), push, pushDecoded, hasBudget);
      return;
    }
    let eqEnd = eqPos;
    while (eqEnd < token.length && token.charCodeAt(eqEnd) === 61) {
      eqEnd += 1;
    }
    const eqLen = eqEnd - eqPos;
    const body = token.slice(segStart, eqPos);
    if (body.length >= 16) {
      if (eqLen <= 2) {
        emitBase64Segment(`${body}${"=".repeat(eqLen)}`, push, pushDecoded, hasBudget);
        if (eqEnd < token.length && hasBudget()) {
          emitBase64Segment(body, push, pushDecoded, hasBudget);
        }
      } else {
        emitBase64Segment(body, push, pushDecoded, hasBudget);
      }
    }
    segStart = eqEnd;
    i = eqEnd;
  }
}

export function extractBase64Texts(text: string, maxDecodedChars: number): string[] {
  const results: string[] = [];
  const seen = new Set<string>();
  let budget = maxDecodedChars;
  const hasBudget = () => budget > 0;

  const pushDecoded = (decoded: string) => {
    if (budget <= 0) return;
    const normalized = normalizeText(decoded).trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    results.push(normalized);
    budget -= normalized.length;
  };

  const push = (candidate: string): boolean => {
    if (budget <= 0) return false;
    const decoded = tryDecodeBase64Token(candidate);
    if (!decoded) return false;
    pushDecoded(decoded);
    return true;
  };

  if (text.includes(";base64,")) {
    for (const match of text.matchAll(DATA_BASE64)) {
      if (budget <= 0) break;
      if (match[1]) push(match[1]);
    }
  }

  if (budget > 0 && text.includes("\n")) {
    for (const block of extractMultilineBase64Linear(text)) {
      if (budget <= 0) break;
      push(block);
    }
  }

  if (budget > 0 && /[ \t\r\n]/.test(text)) {
    for (const run of scanSpacedBase64RunsLinear(text)) {
      if (budget <= 0) break;
      for (const candidate of extractSpacedBase64Candidates(run)) {
        push(candidate);
        if (budget <= 0) break;
      }
    }
  }

  for (const match of text.matchAll(MAXIMAL_BASE64_RUN)) {
    if (budget <= 0) break;
    emitBase64Run(match[0], push, pushDecoded, hasBudget);
  }
  return results;
}
