import { Trans } from "@lingui/react/macro";
import { useQuery } from "@tanstack/react-query";
import { useSpaceQueries } from "../../lib/query/query";

/** The switch can change while a chat is open: the line follows it within a few minutes. */
const REFRESH_MS = 5 * 60 * 1000;

/**
 * Koala fork, Johnny revisore (21/11/2026), experimental: while the space lets Johnny read its
 * chats, every chat shows this line, fixed above the place where one writes. Nobody is read
 * without knowing it.
 */
export function KoalaJohnnyReviewNotice() {
  const queries = useSpaceQueries();
  const status = useQuery({
    ...queries.koalaJohnnyReview.get.queryOptions(),
    retry: false,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  });
  if (!status.data?.enabled) return null;
  return (
    <p
      role="note"
      data-testid="koala-johnny-review-notice"
      className="pointer-events-auto bg-background px-6 pt-1 pb-2 text-center text-body-sm text-muted-foreground"
    >
      <Trans>Johnny (technical support) reads this chat to find errors</Trans>
    </p>
  );
}
