import { Trans, useLingui } from "@lingui/react/macro";
import type { KoalaUseOriginLabel } from "@rakazo/contracts";
import { koalaUseArchiveTitle } from "./koala-use-archive-title";

export function KoalaUseOrigin({ origin }: { origin?: KoalaUseOriginLabel }) {
  const { i18n } = useLingui();
  if (!origin) return null;
  return (
    <span data-koala-use-origin={origin.scope} className="block text-label text-muted-foreground">
      {origin.scope === "common" ? (
        <Trans>Common</Trans>
      ) : (
        <>
          <Trans>Of this chat</Trans>
          {origin.chatTitle ? ` · ${koalaUseArchiveTitle(origin.chatTitle, i18n)}` : ""}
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
