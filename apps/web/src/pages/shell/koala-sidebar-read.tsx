/**
 * Koala fork, barra dell'owner (22/11/2026). A section of the sidebar that depends on its own
 * read («Progetti», «Team») was left out, in silence, when that read had no data: on the owner's
 * phone a first read that failed (the network dropped, or the server was restarting for an
 * update) hid «Progetti» until the page was reloaded, because nothing asked again.
 *
 * These options make such a read ask again by itself: when the app comes back in front, when the
 * network returns, and every 20 seconds while it is failed. KoalaSectionFailed says what happened
 * under the section's heading, with «Riprova», instead of a section that is not there.
 */
import { useLingui } from "@lingui/react/macro";
import type { Query } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import "./koala-agent-role.css";

/** How often a failed read of the sidebar is asked again. */
export const KOALA_READ_AGAIN_MS = 20_000;

export const koalaSidebarRead = {
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  // biome-ignore lint/suspicious/noExplicitAny: the options fit a query of any data and key.
  refetchInterval: (query: Query<any, any, any, any>) =>
    query.state.status === "error" ? KOALA_READ_AGAIN_MS : false,
} as const;

/**
 * Whether a read has failed and still has nothing to show. A read that is being asked again goes
 * back to «waiting», so the last failure is read from the count of its errors: the section's
 * line stays while «Riprova» works, instead of going away and coming back.
 */
export function koalaReadFailed(read: {
  data: unknown;
  isError: boolean;
  errorUpdateCount: number;
}): boolean {
  return read.data === undefined && (read.isError || read.errorUpdateCount > 0);
}

export function KoalaSectionFailed({
  section,
  title,
  text,
  busy,
  onRetry,
}: {
  /** Which section: read by the tests and by the live checks. */
  section: string;
  title: string;
  /** One plain line: what could not be read. */
  text: string;
  busy: boolean;
  onRetry: () => void;
}) {
  const { t } = useLingui();
  return (
    <section data-koala-section-failed={section} aria-label={title}>
      <h2>{title}</h2>
      <p role="status">
        <span>{text}</span>
        <button type="button" disabled={busy} onClick={onRetry}>
          <RotateCw aria-hidden="true" />
          {t`Try again`}
        </button>
      </p>
    </section>
  );
}
