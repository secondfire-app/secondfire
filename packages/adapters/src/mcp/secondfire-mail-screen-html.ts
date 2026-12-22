import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { isRecord } from "@rakazo/core";
import { decodeVariationSelectors, normalizeText } from "./secondfire-mail-screen-decode.js";

const MAX_HTML_ATTRIBUTES = 5_000;
const MAX_WALK_DEPTH = 32;
const MAX_TAG_STACK_DEPTH = 256;
const MAX_CLOSE_TAG_LOOKBACK = 64;

const BLOCK_TAG_NAMES = new Set(
  "p div br li ul ol tr td th table thead tbody tfoot h1 h2 h3 h4 h5 h6 section article header footer nav aside main blockquote pre hr address dt dd figure figcaption title style script template noscript".split(
    " ",
  ),
);

const VOID_TAGS = new Set(
  "area base br col embed hr img input link meta param source track wbr".split(" "),
);

const HTML_TAG_ATTR_VALUE =
  /\b(alt|title|content|aria-label|placeholder|href|srcdoc|value|data-[a-z0-9_-]{1,64})[ \t\r\n]{0,32}=[ \t\r\n]{0,32}(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const HTML_ENTITY = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z]{2,12}));?/g;

const NAMED_HTML_ENTITIES: Record<string, string> = Object.fromEntries([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
  ["nbsp", " "],
  ["tab", "\t"],
  ["newline", "\n"],
  ["colon", ":"],
  ["semi", ";"],
  ["lpar", "("],
  ["rpar", ")"],
  ["lsqb", "["],
  ["rsqb", "]"],
  ["lcub", "{"],
  ["rcub", "}"],
  ["sol", "/"],
  ["bsol", "\\"],
  ["num", "#"],
  ["percnt", "%"],
  ["commat", "@"],
  ["excl", "!"],
  ["quest", "?"],
  ["period", "."],
  ["comma", ","],
  ["ast", "*"],
  ["plus", "+"],
  ["equals", "="],
  ["lowbar", "_"],
  ["hyphen", "-"],
  ["dash", "-"],
  ["ndash", "-"],
  ["mdash", "-"],
  ["rsquo", "'"],
  ["lsquo", "'"],
  ["rdquo", '"'],
  ["ldquo", '"'],
]);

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

const NAMED_CSS_COLORS: Record<string, string> = {
  white: "#ffffff",
  black: "#000000",
  red: "#ff0000",
  lime: "#00ff00",
  blue: "#0000ff",
  yellow: "#ffff00",
  cyan: "#00ffff",
  aqua: "#00ffff",
  magenta: "#ff00ff",
  fuchsia: "#ff00ff",
  silver: "#c0c0c0",
  gray: "#808080",
  grey: "#808080",
  maroon: "#800000",
  olive: "#808000",
  green: "#008000",
  purple: "#800080",
  teal: "#008080",
  navy: "#000080",
  snow: "#fffafa",
  ivory: "#fffff0",
  beige: "#f5f5dc",
  whitesmoke: "#f5f5f5",
  ghostwhite: "#f8f8ff",
  aliceblue: "#f0f8ff",
  lightgray: "#d3d3d3",
  lightgrey: "#d3d3d3",
  darkgray: "#a9a9a9",
  darkgrey: "#a9a9a9",
};

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function toHexByte(value: number): string {
  return clampByte(value).toString(16).padStart(2, "0");
}

function normalizeCssColor(raw: string | undefined): { hex?: string; transparent?: boolean } {
  if (!raw) return {};
  const value = raw.trim().toLowerCase();
  if (!value) return {};
  if (value === "transparent") return { transparent: true };
  const named = NAMED_CSS_COLORS[value];
  if (named) return { hex: named };

  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (/^[0-9a-f]{3}$/.test(hex)) {
      return { hex: `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` };
    }
    if (/^[0-9a-f]{4}$/.test(hex)) {
      if (hex[3] === "0") return { transparent: true };
      return { hex: `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` };
    }
    if (/^[0-9a-f]{6}$/.test(hex)) {
      return { hex: `#${hex}` };
    }
    if (/^[0-9a-f]{8}$/.test(hex)) {
      if (hex.slice(6) === "00") return { transparent: true };
      return { hex: `#${hex.slice(0, 6)}` };
    }
    return {};
  }

  const rgbMatch =
    /^rgba?\(\s*(\d{1,3}%?)\s*[,\s]\s*(\d{1,3}%?)\s*[,\s]\s*(\d{1,3}%?)(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/.exec(
      value,
    );
  if (rgbMatch) {
    const parseChannel = (token: string): number =>
      token.endsWith("%")
        ? (Number.parseFloat(token.slice(0, -1)) / 100) * 255
        : Number.parseInt(token, 10);
    const alphaRaw = rgbMatch[4];
    if (alphaRaw !== undefined) {
      const alpha = alphaRaw.endsWith("%")
        ? Number.parseFloat(alphaRaw.slice(0, -1)) / 100
        : Number.parseFloat(alphaRaw);
      if (Number.isFinite(alpha) && alpha <= 0) return { transparent: true };
    }
    return {
      hex: `#${toHexByte(parseChannel(rgbMatch[1]!))}${toHexByte(parseChannel(rgbMatch[2]!))}${toHexByte(parseChannel(rgbMatch[3]!))}`,
    };
  }

  const hslaZero = /^hsla?\([^,)]+,\s*[^,)]+,\s*[^,)]+,\s*0(?:\.0+)?%?\s*\)$/.test(value);
  if (hslaZero) return { transparent: true };
  return {};
}

function isCssZero(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^0(?:\.0+)?%?$/.test(raw.trim().toLowerCase());
}

function isCssZeroLength(raw: string | undefined): boolean {
  if (!raw) return false;
  return /^0(?:\.0+)?(?:px|pt|em|rem|ex|ch|cm|mm|in|pc|vw|vh|%)?$/.test(raw.trim().toLowerCase());
}

function parseInlineStyle(styleValue: string): Map<string, string> {
  const decls = new Map<string, string>();
  let start = 0;
  while (start < styleValue.length) {
    let end = styleValue.indexOf(";", start);
    if (end === -1) end = styleValue.length;
    const colon = styleValue.indexOf(":", start);
    if (colon !== -1 && colon < end) {
      const prop = styleValue.slice(start, colon).trim().toLowerCase();
      let val = styleValue
        .slice(colon + 1, end)
        .trim()
        .toLowerCase();
      if (val.endsWith("!important")) {
        val = val.slice(0, -10).trim();
      }
      if (prop && val) decls.set(prop, val);
    }
    start = end + 1;
  }
  return decls;
}

interface ParsedTagAttrs {
  style?: string;
  bgcolor?: string;
  hasClass: boolean;
  hasHiddenAttr: boolean;
}

function parseTagAttributesLinear(attrSlice: string): ParsedTagAttrs {
  const result: ParsedTagAttrs = { hasClass: false, hasHiddenAttr: false };
  let i = 0;
  const len = attrSlice.length;

  while (i < len) {
    while (i < len && (attrSlice.charCodeAt(i) <= 32 || attrSlice.charCodeAt(i) === 47)) {
      i += 1;
    }
    if (i >= len) break;

    const nameStart = i;
    while (i < len) {
      const c = attrSlice.charCodeAt(i);
      if (c <= 32 || c === 61 || c === 47 || c === 62) break;
      i += 1;
    }
    const name = attrSlice.slice(nameStart, i).toLowerCase();
    if (!name) {
      i += 1;
      continue;
    }

    while (i < len && attrSlice.charCodeAt(i) <= 32) i += 1;
    let value: string | undefined;
    if (i < len && attrSlice.charCodeAt(i) === 61) {
      i += 1;
      while (i < len && attrSlice.charCodeAt(i) <= 32) i += 1;
      if (i < len) {
        const quote = attrSlice.charCodeAt(i);
        if (quote === 34 || quote === 39) {
          i += 1;
          const valStart = i;
          const close = attrSlice.indexOf(quote === 34 ? '"' : "'", i);
          if (close === -1) {
            value = attrSlice.slice(valStart);
            i = len;
          } else {
            value = attrSlice.slice(valStart, close);
            i = close + 1;
          }
        } else {
          const valStart = i;
          while (i < len && attrSlice.charCodeAt(i) > 32 && attrSlice.charCodeAt(i) !== 62) {
            i += 1;
          }
          value = attrSlice.slice(valStart, i);
        }
      }
    }

    if (name === "style" && value !== undefined) {
      result.style = value;
    } else if (name === "bgcolor" && value !== undefined) {
      result.bgcolor = value;
    } else if (name === "class" && value && value.trim().length > 0) {
      result.hasClass = true;
    } else if (name === "hidden") {
      const lowered = (value ?? "").trim().toLowerCase();
      if (lowered === "" || lowered === "hidden" || lowered === "true") {
        result.hasHiddenAttr = true;
      }
    }
  }
  return result;
}

function extractExplicitBgFromStyle(decls: Map<string, string>): {
  color?: string;
  resetsInherited: boolean;
} {
  const bgColor = decls.get("background-color");
  if (bgColor !== undefined) {
    const parsed = normalizeCssColor(bgColor);
    return { color: parsed.hex, resetsInherited: true };
  }
  const bg = decls.get("background");
  if (bg !== undefined) {
    const parsed = normalizeCssColor(bg);
    return { color: parsed.hex, resetsInherited: true };
  }
  if (decls.has("background-image")) {
    return { color: undefined, resetsInherited: true };
  }
  return { color: undefined, resetsInherited: false };
}

function inspectTagVisibility(
  attrs: ParsedTagAttrs,
  parentBg: string | undefined,
): { hidden: boolean; activeBg: string | undefined } {
  const decls = attrs.style ? parseInlineStyle(attrs.style) : undefined;
  const styleBg = decls ? extractExplicitBgFromStyle(decls) : undefined;
  const attrBg = attrs.bgcolor ? normalizeCssColor(attrs.bgcolor).hex : undefined;

  let activeBg: string | undefined;
  if (styleBg?.resetsInherited) {
    activeBg = styleBg.color;
  } else if (attrBg) {
    activeBg = attrBg;
  } else if (attrs.hasClass) {
    // A CSS class can set a contrasting background via <style> (e.g., white text on a dark button).
    activeBg = undefined;
  } else {
    activeBg = parentBg;
  }

  if (attrs.hasHiddenAttr) return { hidden: true, activeBg };
  if (!decls) return { hidden: false, activeBg };

  const display = decls.get("display");
  if (display === "none") return { hidden: true, activeBg };

  const visibility = decls.get("visibility");
  if (visibility === "hidden" || visibility === "collapse") return { hidden: true, activeBg };

  if (isCssZero(decls.get("opacity"))) return { hidden: true, activeBg };
  if (isCssZeroLength(decls.get("font-size"))) return { hidden: true, activeBg };

  const overflow = decls.get("overflow");
  const overflowX = decls.get("overflow-x");
  const overflowY = decls.get("overflow-y");
  const clipsBoth = overflow === "hidden" || overflow === "clip";
  const clipsY = clipsBoth || overflowY === "hidden" || overflowY === "clip";
  const clipsX = clipsBoth || overflowX === "hidden" || overflowX === "clip";
  if (
    clipsY &&
    (isCssZeroLength(decls.get("height")) || isCssZeroLength(decls.get("max-height")))
  ) {
    return { hidden: true, activeBg };
  }
  if (clipsX && (isCssZeroLength(decls.get("width")) || isCssZeroLength(decls.get("max-width")))) {
    return { hidden: true, activeBg };
  }

  const colorRaw = decls.get("color");
  if (colorRaw) {
    const color = normalizeCssColor(colorRaw);
    if (color.transparent) return { hidden: true, activeBg };
    if (color.hex && activeBg && color.hex === activeBg) {
      return { hidden: true, activeBg };
    }
  }

  return { hidden: false, activeBg };
}

function findRawTextCloseTag(text: string, tagName: string, from: number): number {
  let cursor = from;
  const targetLen = tagName.length;
  while (cursor < text.length) {
    const lt = text.indexOf("</", cursor);
    if (lt === -1) return -1;
    const nameStart = lt + 2;
    if (
      nameStart + targetLen <= text.length &&
      text.slice(nameStart, nameStart + targetLen).toLowerCase() === tagName
    ) {
      const after = nameStart + targetLen;
      if (after < text.length) {
        const nextCode = text.charCodeAt(after);
        if (nextCode <= 32 || nextCode === 62) {
          const gt = text.indexOf(">", after);
          return gt === -1 ? -1 : gt + 1;
        }
      }
    }
    cursor = lt + 2;
  }
  return -1;
}

function extractHiddenFragmentText(
  fragment: string,
  isComment: boolean,
): { status: "empty" } | { status: "ok"; text: string } | { status: "attribute_limit_exceeded" } {
  const smuggled = decodeVariationSelectors(fragment)
    .map((s) => normalizeText(s).trim())
    .filter((s) => s.length > 0);

  if (isComment) {
    const clean = normalizeText(fragment).trim();
    const parts = [clean, ...smuggled].filter((p) => p.length > 0);
    return parts.length > 0 ? { status: "ok", text: parts.join("\n") } : { status: "empty" };
  }

  const html = extractHtmlText(fragment);
  if (html.status === "attribute_limit_exceeded") {
    return { status: "attribute_limit_exceeded" };
  }
  const plain = html.status === "ok" ? html.text.trim() : "";
  const parts = [plain, ...smuggled].filter((p) => p.length > 0);
  return parts.length > 0 ? { status: "ok", text: parts.join("\n") } : { status: "empty" };
}

interface StackFrame {
  tagName: string;
  startedHidden: boolean;
  bg?: string;
}

interface HiddenHtmlStripResult {
  text: string;
  stripped: boolean;
  hiddenTexts: string[];
  attributeLimitExceeded: boolean;
}

/**
 * Strips hidden HTML elements (comments, `hidden` attr, `display:none`, `visibility:hidden`,
 * zero-size/opacity, and text matching an explicitly declared background color) in a single O(N)
 * pass while extracting their decoded text separately so Model Armor can screen it in isolation.
 */
function stripHiddenHtmlFromString(text: string): HiddenHtmlStripResult {
  if (!text.includes("<")) {
    return { text, stripped: false, hiddenTexts: [], attributeLimitExceeded: false };
  }

  const out: string[] = [];
  const hiddenTexts: string[] = [];
  const seenHidden = new Set<string>();
  const stack: StackFrame[] = [];
  let hiddenDepth = 0;
  let hiddenStart = -1;
  let stripped = false;
  let attributeLimitExceeded = false;

  const recordHidden = (fragment: string, isComment: boolean) => {
    const extracted = extractHiddenFragmentText(fragment, isComment);
    if (extracted.status === "attribute_limit_exceeded") {
      attributeLimitExceeded = true;
      return;
    }
    if (extracted.status === "ok" && !seenHidden.has(extracted.text)) {
      seenHidden.add(extracted.text);
      hiddenTexts.push(extracted.text);
    }
  };

  let i = 0;
  while (i < text.length) {
    const lt = text.indexOf("<", i);
    if (lt === -1) {
      if (hiddenDepth === 0) out.push(text.slice(i));
      break;
    }
    if (lt > i && hiddenDepth === 0) {
      out.push(text.slice(i, lt));
    }

    if (text.startsWith("<!--", lt)) {
      const endComment = text.indexOf("-->", lt + 4);
      if (endComment === -1) {
        // Unclosed comment: keep verbatim when uncertain so visible text is never dropped.
        if (hiddenDepth === 0) out.push(text.slice(lt));
        break;
      }
      stripped = true;
      if (hiddenDepth === 0) {
        recordHidden(text.slice(lt + 4, endComment), true);
      }
      i = endComment + 3;
      continue;
    }

    const isClose = text[lt + 1] === "/";
    const nameStart = isClose ? lt + 2 : lt + 1;
    const firstCode = text.charCodeAt(nameStart);
    const isAlpha = (firstCode >= 65 && firstCode <= 90) || (firstCode >= 97 && firstCode <= 122);
    if (!isAlpha) {
      if (hiddenDepth === 0) out.push("<");
      i = lt + 1;
      continue;
    }

    const gt = text.indexOf(">", nameStart);
    if (gt === -1) {
      if (hiddenDepth === 0) out.push(text.slice(lt));
      break;
    }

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

    if (!isClose && (tagName === "style" || tagName === "script")) {
      const rawEnd = findRawTextCloseTag(text, tagName, gt + 1);
      if (rawEnd === -1) {
        if (hiddenDepth === 0) out.push(text.slice(lt));
        break;
      }
      if (hiddenDepth === 0) out.push(text.slice(lt, rawEnd));
      i = rawEnd;
      continue;
    }

    if (isClose) {
      let matchIdx = -1;
      const minIdx = Math.max(0, stack.length - MAX_CLOSE_TAG_LOOKBACK);
      for (let k = stack.length - 1; k >= minIdx; k -= 1) {
        if (stack[k]!.tagName === tagName) {
          matchIdx = k;
          break;
        }
      }
      if (matchIdx === -1) {
        if (hiddenDepth === 0) out.push(text.slice(lt, gt + 1));
        i = gt + 1;
        continue;
      }

      const matchedStartedHidden = stack[matchIdx]!.startedHidden;
      const wasHidden = hiddenDepth > 0;
      for (let k = stack.length - 1; k >= matchIdx; k -= 1) {
        if (stack[k]!.startedHidden) hiddenDepth -= 1;
      }
      stack.length = matchIdx;

      if (wasHidden && hiddenDepth === 0) {
        if (matchedStartedHidden) {
          recordHidden(text.slice(hiddenStart, gt + 1), false);
        } else {
          // A visible ancestor closed an unclosed hidden child: record up to the ancestor close tag
          // and preserve the ancestor close tag so surrounding markup stays balanced.
          recordHidden(text.slice(hiddenStart, lt), false);
          out.push(text.slice(lt, gt + 1));
        }
        hiddenStart = -1;
      } else if (!wasHidden) {
        out.push(text.slice(lt, gt + 1));
      }
      i = gt + 1;
      continue;
    }

    const selfClosing = VOID_TAGS.has(tagName) || tagContent.trimEnd().endsWith("/");
    if (hiddenDepth > 0) {
      if (!selfClosing && stack.length < MAX_TAG_STACK_DEPTH) {
        stack.push({ tagName, startedHidden: false, bg: stack[stack.length - 1]?.bg });
      }
      i = gt + 1;
      continue;
    }

    const attrSlice = tagContent.slice(nameEnd);
    const parentBg = stack[stack.length - 1]?.bg;
    const attrs =
      attrSlice.length > 0
        ? parseTagAttributesLinear(attrSlice)
        : { hasClass: false, hasHiddenAttr: false };
    const { hidden, activeBg } = inspectTagVisibility(attrs, parentBg);

    if (hidden) {
      stripped = true;
      if (selfClosing) {
        recordHidden(text.slice(lt, gt + 1), false);
      } else {
        hiddenStart = lt;
        hiddenDepth = 1;
        if (stack.length < MAX_TAG_STACK_DEPTH) {
          stack.push({ tagName, startedHidden: true, bg: activeBg });
        }
      }
    } else {
      out.push(text.slice(lt, gt + 1));
      if (!selfClosing && stack.length < MAX_TAG_STACK_DEPTH) {
        stack.push({ tagName, startedHidden: false, bg: activeBg });
      }
    }
    i = gt + 1;
  }

  if (hiddenDepth > 0 && hiddenStart !== -1) {
    recordHidden(text.slice(hiddenStart), false);
  }

  if (!stripped) {
    return { text, stripped: false, hiddenTexts: [], attributeLimitExceeded };
  }
  return {
    text: out.join(""),
    stripped: true,
    hiddenTexts,
    attributeLimitExceeded,
  };
}

interface HiddenStripWalkState {
  stripped: boolean;
  hiddenTexts: string[];
  seenHidden: Set<string>;
  attributeLimitExceeded: boolean;
  visited: WeakMap<object, unknown>;
}

function addHiddenTexts(state: HiddenStripWalkState, res: HiddenHtmlStripResult): void {
  if (res.stripped) state.stripped = true;
  if (res.attributeLimitExceeded) state.attributeLimitExceeded = true;
  for (const text of res.hiddenTexts) {
    if (!state.seenHidden.has(text)) {
      state.seenHidden.add(text);
      state.hiddenTexts.push(text);
    }
  }
}

function stripHiddenHtmlJsonOrString(text: string, state: HiddenStripWalkState): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object") {
        const innerState: HiddenStripWalkState = {
          stripped: false,
          hiddenTexts: state.hiddenTexts,
          seenHidden: state.seenHidden,
          attributeLimitExceeded: false,
          visited: new WeakMap(),
        };
        const cleaned = stripHiddenHtmlDeepWalk(parsed, innerState, 0);
        if (innerState.attributeLimitExceeded) state.attributeLimitExceeded = true;
        if (innerState.stripped) {
          state.stripped = true;
          return JSON.stringify(cleaned);
        }
        return text;
      }
    } catch {
      // Not JSON; handle as plain/HTML string below.
    }
  }
  const res = stripHiddenHtmlFromString(text);
  addHiddenTexts(state, res);
  return res.stripped ? res.text : text;
}

function stripHiddenHtmlDeepWalk(
  value: unknown,
  state: HiddenStripWalkState,
  depth: number,
): unknown {
  if (depth > MAX_WALK_DEPTH) return value;
  if (typeof value === "string") {
    return stripHiddenHtmlJsonOrString(value, state);
  }
  if (typeof value !== "object" || value === null) return value;
  const cached = state.visited.get(value);
  if (cached !== undefined) return cached;

  if (Array.isArray(value)) {
    const out: unknown[] = [];
    state.visited.set(value, out);
    let anyChanged = false;
    for (const item of value) {
      const cleaned = stripHiddenHtmlDeepWalk(item, state, depth + 1);
      if (cleaned !== item) anyChanged = true;
      out.push(cleaned);
    }
    return anyChanged ? out : value;
  }

  const record = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  state.visited.set(value, out);
  let anyChanged = false;
  for (const [key, child] of Object.entries(record)) {
    const cleaned = stripHiddenHtmlDeepWalk(child, state, depth + 1);
    if (cleaned !== child) anyChanged = true;
    out[key] = cleaned;
  }
  return anyChanged ? out : value;
}

export function stripHiddenHtmlDeep<T>(value: T): {
  value: T;
  stripped: boolean;
  hiddenTexts: string[];
  attributeLimitExceeded: boolean;
} {
  const state: HiddenStripWalkState = {
    stripped: false,
    hiddenTexts: [],
    seenHidden: new Set(),
    attributeLimitExceeded: false,
    visited: new WeakMap(),
  };
  const cleaned = stripHiddenHtmlDeepWalk(value, state, 0) as T;
  return {
    value: state.stripped ? cleaned : value,
    stripped: state.stripped,
    hiddenTexts: state.hiddenTexts,
    attributeLimitExceeded: state.attributeLimitExceeded,
  };
}

export function stripHiddenHtmlFromResult(result: CallToolResult): {
  result: CallToolResult;
  stripped: boolean;
  hiddenTexts: string[];
  attributeLimitExceeded: boolean;
} {
  if (!isRecord(result)) {
    return { result, stripped: false, hiddenTexts: [], attributeLimitExceeded: false };
  }
  const { value, stripped, hiddenTexts, attributeLimitExceeded } = stripHiddenHtmlDeep(result);
  return {
    result: value,
    stripped,
    hiddenTexts,
    attributeLimitExceeded,
  };
}
