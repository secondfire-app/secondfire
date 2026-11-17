import { Trans } from "@lingui/react/macro";
import type { KoalaUseOriginLabel } from "@rakazo/contracts";

export function KoalaUseOrigin({ origin }: { origin?: KoalaUseOriginLabel }) {
  if (!origin) return null;
  return (
    <span data-koala-use-origin={origin.scope} className="block text-label text-muted-foreground">
      {origin.scope === "common" ? (
        <Trans>Common</Trans>
      ) : (
        <>
          <Trans>Of this chat</Trans>
          {origin.chatTitle ? ` · ${origin.chatTitle}` : ""}
        </>
      )}
    </span>
  );
}
export function koalaUseMemoryLabel(doc: { path: string; useOrigin?: KoalaUseOriginLabel }) {
  return doc.useOrigin?.scope === "chat" && doc.path.startsWith("koala-use/")
    ? doc.path.split("/").slice(2).join("/")
    : doc.path;
}
