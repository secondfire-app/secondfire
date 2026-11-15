import type { ReactNode } from "react";
import ReactMarkdown from "react-markdown";

/** Document text never runs HTML or fetches embedded images. The host owns link navigation. */
export function DocumentMarkdown({
  children,
  renderLink,
}: {
  children: string;
  renderLink: (href: string | undefined, label: ReactNode) => ReactNode;
}) {
  return (
    <ReactMarkdown
      skipHtml
      components={{
        img: ({ alt }) => <span>{alt}</span>,
        a: ({ href, children }) => renderLink(href, children),
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
