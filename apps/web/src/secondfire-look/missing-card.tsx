import { Trans } from "@lingui/react/macro";
import { Button, Spinner } from "@secondfire/ui-web";

/** An expired link must never turn into a different decision, even on a narrow screen. */
export function MissingCard({
  loading,
  failed,
  onBack,
}: {
  loading: boolean;
  failed: boolean;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      {loading ? (
        <Spinner />
      ) : (
        <>
          <p role="status">
            {failed ? (
              <Trans>Could not load cards right now.</Trans>
            ) : (
              <Trans>This request is no longer available.</Trans>
            )}
          </p>
          <Button className="md:hidden" variant="secondary" onClick={onBack}>
            <Trans>Back to list</Trans>
          </Button>
        </>
      )}
    </div>
  );
}
