/** Characters kept before the extension, so similar names stay apart when shortened. */
const TAIL_STEM = 6;
/** Longest suffix still read as an extension (".docx", ".tar.gz" counts as ".gz"). */
const MAX_EXTENSION = 9;

/**
 * Koala: splits a file name for a middle ellipsis. The head shrinks with an ellipsis, the tail
 * (the end of the name and its extension) always stays visible: «relazione-tri…2026.pdf».
 */
export function splitFileName(name: string): { head: string; tail: string } {
  const chars = Array.from(name);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= MAX_EXTENSION ? name.slice(dot) : "";
  const tailLength = Array.from(extension).length + TAIL_STEM;
  if (chars.length <= tailLength + 2) return { head: name, tail: "" };
  return { head: chars.slice(0, -tailLength).join(""), tail: chars.slice(-tailLength).join("") };
}

/** The file name on one line, shortened in the middle when the card is narrow. */
export function FileCardName({ name, className }: { name: string; className?: string }) {
  const { head, tail } = splitFileName(name);
  return (
    <span data-file-name title={name} className={`flex min-w-0 ${className ?? ""}`}>
      <span className="truncate">{head}</span>
      {tail ? <span className="shrink-0 whitespace-pre">{tail}</span> : null}
    </span>
  );
}
