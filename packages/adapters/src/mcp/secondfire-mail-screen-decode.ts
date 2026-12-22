const MAX_HTML_ATTRIBUTES = 5_000;
const SEGMENT_DECODE_THRESHOLD = 4_000;
const LONG_LINE_CONTEXT_RADIUS = 256;

const BLOCK_TAG_NAMES = new Set(
  "p div br li ul ol tr td th table thead tbody tfoot h1 h2 h3 h4 h5 h6 section article header footer nav aside main blockquote pre hr address dt dd figure figcaption title style script template noscript".split(
    " ",
  ),
);

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  tab: "\t",
  newline: "\n",
  colon: ":",
  semi: ";",
  lpar: "(",
  rpar: ")",
  lsqb: "[",
  rsqb: "]",
  lcub: "{",
  rcub: "}",
  sol: "/",
  bsol: "\\",
  num: "#",
  percnt: "%",
  commat: "@",
  excl: "!",
  quest: "?",
  period: ".",
  comma: ",",
  ast: "*",
  plus: "+",
  equals: "=",
  lowbar: "_",
  hyphen: "-",
  dash: "-",
  ndash: "-",
  mdash: "-",
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
};

const INVISIBLE_AND_VS_CHARS =
  /(?:\u00AD|\u180B|\u180C|\u180D|\u180E|\u180F|[\u200B-\u200F]|[\u202A-\u202E]|[\u2060-\u206F]|[\uFE00-\uFE0F]|\uFEFF|[\u{E0100}-\u{E01EF}])/gu;
const UNICODE_TAG_RANGE = /[\u{E0020}-\u{E007E}]/gu;
const HTML_TAG_ATTR_VALUE =
  /\b(alt|title|content|aria-label|placeholder|href|srcdoc|value|data-[a-z0-9_-]{1,64})[ \t\r\n]{0,32}=[ \t\r\n]{0,32}(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const HTML_ENTITY = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,12}));?/g;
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

function decodeHtmlEntitiesOnce(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(HTML_ENTITY, (match, hex?: string, dec?: string, named?: string) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      if (code >= 0x09 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (dec) {
      const code = Number.parseInt(dec, 10);
      if (code >= 0x09 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return match;
        }
      }
      return match;
    }
    if (named) {
      const mapped = NAMED_HTML_ENTITIES[named.toLowerCase()];
      if (mapped !== undefined) return mapped;
    }
    return match;
  });
}

type HtmlExtractionResult =
  | { status: "none" }
  | { status: "ok"; text: string }
  | { status: "attribute_limit_exceeded" };

export function extractHtmlText(text: string): HtmlExtractionResult {
  const hasLt = text.includes("<");
  const hasAmp = text.includes("&");
  if (!hasLt && !hasAmp) return { status: "none" };

  let hasMarkup = false;
  const plainChunks: string[] = [];
  const extras: string[] = [];
  const seenExtras = new Set<string>();
  let attrCount = 0;

  const pushExtra = (raw: string) => {
    const cleaned = normalizeText(decodeHtmlEntitiesOnce(raw)).trim();
    if (cleaned.length < 4 || seenExtras.has(cleaned)) return;
    seenExtras.add(cleaned);
    extras.push(cleaned);
  };

  if (hasLt) {
    let i = 0;
    while (i < text.length) {
      const lt = text.indexOf("<", i);
      if (lt === -1) {
        plainChunks.push(text.slice(i));
        break;
      }
      if (lt > i) plainChunks.push(text.slice(i, lt));

      if (text.startsWith("<!--", lt)) {
        const endComment = text.indexOf("-->", lt + 4);
        if (endComment === -1) {
          plainChunks.push(text.slice(lt));
          break;
        }
        hasMarkup = true;
        const inner = text.slice(lt + 4, endComment);
        plainChunks.push("\n", inner, "\n");
        if (inner.trim()) pushExtra(inner);
        i = endComment + 3;
        continue;
      }

      const isClose = text[lt + 1] === "/";
      const nameStart = isClose ? lt + 2 : lt + 1;
      const firstChar = text.charCodeAt(nameStart);
      const isAlpha = (firstChar >= 65 && firstChar <= 90) || (firstChar >= 97 && firstChar <= 122);
      if (!isAlpha) {
        plainChunks.push("<");
        i = lt + 1;
        continue;
      }

      const gt = text.indexOf(">", nameStart);
      if (gt === -1) {
        plainChunks.push(text.slice(lt));
        break;
      }
      hasMarkup = true;
      const tagContent = text.slice(nameStart, gt);
      let nameEnd = 0;
      while (nameEnd < tagContent.length) {
        const c = tagContent.charCodeAt(nameEnd);
        const ok =
          (c >= 65 && c <= 90) ||
          (c >= 97 && c <= 122) ||
          (c >= 48 && c <= 57) ||
          c === 45 ||
          c === 58;
        if (!ok) break;
        nameEnd += 1;
      }
      const tagName = tagContent.slice(0, nameEnd).toLowerCase();
      if (BLOCK_TAG_NAMES.has(tagName)) plainChunks.push("\n");

      if (!isClose && nameEnd < tagContent.length) {
        const attrSlice = tagContent.slice(nameEnd);
        if (attrSlice.includes("=")) {
          for (const attrMatch of attrSlice.matchAll(HTML_TAG_ATTR_VALUE)) {
            attrCount += 1;
            if (attrCount > MAX_HTML_ATTRIBUTES) {
              return { status: "attribute_limit_exceeded" };
            }
            const attrName = (attrMatch[1] ?? "").toLowerCase();
            const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? "";
            if (!value) continue;
            // Plain http(s) hrefs are already verbatim in the raw HTML (and any %XX encoding is
            // decoded by decodeUrlTextOnce), so only duplicate href when entities transformed it
            // or it is not an ordinary http(s) URL.
            if (
              attrName === "href" &&
              /^https?:\/\//i.test(value) &&
              decodeHtmlEntitiesOnce(value) === value
            ) {
              continue;
            }
            pushExtra(value);
          }
        }
      }
      i = gt + 1;
    }
  }

  if (!hasMarkup) {
    if (!hasAmp) return { status: "none" };
    const decoded = normalizeText(decodeHtmlEntitiesOnce(text)).trim();
    if (!decoded || decoded === text.trim()) return { status: "none" };
    return { status: "ok", text: decoded };
  }

  const plain = normalizeText(decodeHtmlEntitiesOnce(plainChunks.join("")));
  const plainLines = plain.split("\n").map((line) => line.trimEnd());
  const plainLineSet = new Set<string>();
  for (const line of plainLines) {
    const trimmed = line.trim();
    if (trimmed) plainLineSet.add(trimmed);
  }
  const uniqueExtras = extras.filter((item) => !plainLineSet.has(item));
  const combined =
    uniqueExtras.length > 0
      ? `${plainLines.join("\n")}\n${uniqueExtras.join("\n")}`
      : plainLines.join("\n");
  const normalized = combined.replace(/\n{3,}/g, "\n\n").trim();
  if (!normalized || normalized === text.trim()) return { status: "none" };
  return { status: "ok", text: normalized };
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

function emitBase64Segment(
  seg: string,
  push: (candidate: string) => void,
  hasBudget: () => boolean,
): void {
  if (!hasBudget() || seg.length < 16) return;
  if (VALID_BASE64_TOKEN.test(seg)) {
    push(seg);
    if (!hasBudget()) return;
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
        push(piece);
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
    if (VALID_BASE64_TOKEN.test(suffix)) push(suffix);
  }
}

function emitBase64Run(
  token: string,
  push: (candidate: string) => void,
  hasBudget: () => boolean,
): void {
  if (!token.includes("=")) {
    emitBase64Segment(token, push, hasBudget);
    return;
  }
  let segStart = 0;
  let i = 0;
  while (i < token.length && hasBudget()) {
    const eqPos = token.indexOf("=", i);
    if (eqPos === -1) {
      emitBase64Segment(token.slice(segStart), push, hasBudget);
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
        emitBase64Segment(`${body}${"=".repeat(eqLen)}`, push, hasBudget);
        if (eqEnd < token.length && hasBudget()) {
          emitBase64Segment(body, push, hasBudget);
        }
      } else {
        emitBase64Segment(body, push, hasBudget);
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

  const push = (candidate: string) => {
    if (budget <= 0) return;
    const decoded = tryDecodeBase64Token(candidate);
    if (!decoded) return;
    const normalized = normalizeText(decoded).trim();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    results.push(normalized);
    budget -= normalized.length;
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
    emitBase64Run(match[0], push, hasBudget);
  }
  return results;
}
