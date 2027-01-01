// SECONDFIRE: feed-depth

/** The index after a comment, CDATA section or declaration. CDATA text is kept for the reader. */
export function skipFeedDecoration(
  xml: string,
  start: number,
): { end: number; cdata?: string } | undefined {
  if (xml.startsWith("<!--", start)) {
    const end = xml.indexOf("-->", start + 4);
    return { end: end === -1 ? xml.length : end + 3 };
  }
  if (xml.startsWith("<![CDATA[", start)) {
    const end = xml.indexOf("]]>", start + 9);
    return {
      end: end === -1 ? xml.length : end + 3,
      cdata: xml.slice(start + 9, end === -1 ? xml.length : end),
    };
  }
  if (xml.startsWith("<!", start) || xml.startsWith("<?", start)) {
    const end = xml.indexOf(">", start + 2);
    return { end: end === -1 ? xml.length : end + 1 };
  }
  return undefined;
}
