import { Trans } from "@lingui/react/macro";
import type { DashboardCardItem } from "@secondfire/contracts";
import { homeSendTarget } from "@secondfire/core/secondfire-home";
import { BotAvatar, Button, Spinner } from "@secondfire/ui-web";
import { Portraits } from "@secondfire/ui-web/secondfire-avatar";
import { Suspense, useContext } from "react";
import type { AskCardProps } from "../components/messages/AskCard";
import { AskCard } from "../components/messages/AskCard";
import { RequestFace, ReviewFiles } from "./look-parts";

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

/** The queue keeps its original face and no extra reads unless the frame supplies portraits. */
export function QueueFace({
  card,
  size,
  selected,
}: {
  card: DashboardCardItem;
  size: number;
  selected: boolean;
}) {
  const face = <BotAvatar identity={card.botId} color={card.botAvatarColor} size={size} />;
  return useContext(Portraits) ? (
    <Suspense fallback={face}>
      <RequestFace card={card} size={size} selected={selected}>
        {face}
      </RequestFace>
    </Suspense>
  ) : (
    face
  );
}

export function QueueAsk({ card, ...props }: AskCardProps & { card: DashboardCardItem }) {
  // An editable fallback would lose its draft when the attachment tools arrive.
  return useContext(Portraits) && homeSendTarget(card) ? (
    <Suspense fallback={<Spinner />}>
      <ReviewFiles card={card}>{(review) => <AskCard {...props} review={review} />}</ReviewFiles>
    </Suspense>
  ) : (
    <AskCard {...props} />
  );
}
