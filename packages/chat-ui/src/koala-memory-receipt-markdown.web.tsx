import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Node = {
  type: string;
  spread?: boolean;
  value?: string;
  children?: Node[];
  data?: { hProperties?: { className: string } };
};
const decision =
  /^(Sostituito|Confermato) il (?:[1-9]|[12]\d|3[01]) (?:gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)(?: \d{4})?\b/;
const struck = (nodes: Node[] = []) =>
  nodes.some((node) => node.type === "delete") &&
  nodes.every((node) => node.type === "delete" || (node.type === "text" && !node.value?.trim()));
const text = (node: Node): string => node.value ?? node.children?.map(text).join("") ?? "";
const note = (children: Node[]): Node => ({
  type: "paragraph",
  children,
  data: { hProperties: { className: "koala-memory-receipt-note" } },
});

/** Decision lines are sheet text. Only a line immediately following a fact receives note styling. */
function decisionNotes() {
  return (tree: Node) => {
    function visit(parent: Node) {
      if (!parent.children) return;
      const result: Node[] = [];
      for (const node of parent.children) {
        if (node.type !== "paragraph") {
          visit(node);
          result.push(node);
          continue;
        }
        const lines: Node[][] = [[]];
        const separators: Node[] = [];
        for (const child of node.children ?? []) {
          if (child.type === "break") {
            separators.push(child);
            lines.push([]);
            continue;
          }
          if (child.type !== "text") {
            lines.at(-1)!.push(child);
            continue;
          }
          child.value!.split("\n").forEach((value, index) => {
            if (index) {
              separators.push({ type: "text", value: "\n" });
              lines.push([]);
            }
            lines.at(-1)!.push({ type: "text", value });
          });
        }
        let body: Node[] = [];
        for (const [index, line] of lines.entries()) {
          const previous = result.at(-1);
          const match = decision.exec(line.map(text).join(""));
          const previousLine = index
            ? lines[index - 1]
            : previous?.type === "list"
              ? previous.children?.at(-1)?.children?.at(-1)?.children
              : previous?.children;
          if (
            match &&
            (match[1] !== "Sostituito" || struck(previousLine)) &&
            (body.length || previous?.type === "paragraph" || previous?.type === "list")
          ) {
            if (body.length) {
              result.push({ ...node, children: body });
              body = [];
            }
            result.push(note(line));
          } else {
            if (body.length) body.push(separators[index - 1]!);
            body.push(...line);
          }
        }
        if (body.length) result.push({ ...node, children: body });
      }
      parent.children = result;
      if (parent.type === "listItem") {
        if (
          result.some((node) => node.data?.hProperties?.className === "koala-memory-receipt-note")
        )
          parent.spread = true;
        const first = result[0];
        if (
          first?.type === "paragraph" &&
          first.children?.some((node) => node.type === "delete") &&
          first.children.every(
            (node) => node.type === "delete" || (node.type === "text" && !node.value?.trim()),
          )
        )
          parent.data = { hProperties: { className: "koala-memory-receipt-replaced" } };
      }
    }
    visit(tree);
  };
}

export function KoalaMemoryReceiptMarkdown({
  children,
  renderLink,
}: {
  children: string;
  renderLink: (href: string | undefined, label: ReactNode) => ReactNode;
}) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[[remarkGfm, { singleTilde: false }], decisionNotes]}
      components={{
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ href, children }) => renderLink(href, children),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
