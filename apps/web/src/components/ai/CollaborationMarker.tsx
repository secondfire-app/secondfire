import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import { splitPeerLabel } from "@rakazo/core";
import type { GroupAvatarMember } from "@rakazo/ui-web";
import { BotAvatar, GroupAvatar } from "@rakazo/ui-web";

export function CollaborationMarker({
  color,
  avatarSet,
  koalaAppearance,
  identity,
  label,
  peerName,
  onClick,
}: {
  color: string;
  koalaAppearance?: KoalaAppearance;
  avatarSet?: BotAvatarSet;
  identity: string;
  label: string;
  peerName: string;
  onClick: () => void;
}) {
  const parts = splitPeerLabel(label, peerName);
  return (
    <div className="flex min-w-0 max-w-full justify-center">
      <button
        type="button"
        data-testid="peer-receipt-chip"
        aria-label={label}
        onClick={onClick}
        className="inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-1 text-body-sm text-muted-foreground transition-colors hover:text-foreground/75 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
      >
        {parts.before ? <span className="whitespace-pre-wrap">{parts.before}</span> : null}
        <BotAvatar
          avatarSet={avatarSet}
          koalaAppearance={koalaAppearance}
          color={color}
          identity={identity}
          size={16}
        />
        {parts.name ? (
          <span dir="auto" className="truncate font-medium">
            {parts.name}
          </span>
        ) : null}
        {parts.after ? <span className="whitespace-pre-wrap">{parts.after}</span> : null}
      </button>
    </div>
  );
}

/** The avatar's slot in the line: a smaller figure stays centered in it, so labels line up. */
const GLYPH_SLOT = 28;

/**
 * The working bot with what it is doing right now, such as its current tool call.
 * Koala fork, lo stato di Johnny si vede (22/11/2026): the same line shows Johnny's state. It may
 * be `quiet` (a fact, nothing in progress: no shimmer), end with three animated `dots`, show a
 * smaller figure and a short `detail` that is never cut. Always one line: the label truncates.
 * With `onToggle` the label is a key: a tap shows it whole (`expanded`), or shows the longer
 * `detailText` in its place, and a second tap folds it back.
 */
export function ActiveBotGlyph({
  bots,
  label,
  avatarSize = GLYPH_SLOT,
  quiet = false,
  dots = false,
  detail,
  expanded = false,
  onToggle,
  detailText,
}: {
  bots: GroupAvatarMember[];
  label: string;
  avatarSize?: number;
  quiet?: boolean;
  dots?: boolean;
  detail?: string;
  expanded?: boolean;
  onToggle?: () => void;
  /** The whole sentence behind a short label, shown while `expanded`. */
  detailText?: string;
}) {
  const shown = expanded && detailText ? detailText : label;
  const labelClass = `min-w-0 text-body-lg text-muted-foreground${quiet ? "" : " text-shimmer"}${
    expanded ? " whitespace-normal break-words" : " truncate"
  }`;
  return (
    <div role="status" className="flex min-h-10 min-w-0 items-center gap-2.5 px-1">
      <span
        className="flex flex-none items-center justify-center"
        style={{ width: GLYPH_SLOT, height: GLYPH_SLOT }}
      >
        <GroupAvatar members={bots} size={avatarSize} />
      </span>
      <span className="flex min-w-0 items-baseline">
        {onToggle ? (
          <button
            type="button"
            dir="auto"
            title={detailText ?? label}
            aria-expanded={expanded}
            onClick={onToggle}
            // The finger's target is the whole row's height, taller than the words.
            className={`${labelClass} relative text-start before:absolute before:-inset-y-2.5 before:inset-x-0 before:content-[''] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring`}
          >
            {shown}
          </button>
        ) : (
          <span
            key={label}
            dir="auto"
            title={label}
            className={`${labelClass}${quiet ? "" : " animate-in fade-in-0 slide-in-from-bottom-1 duration-150 motion-reduce:animate-none"}`}
          >
            {label}
          </span>
        )}
        {/* Outside the shimmer: a fading child of clipped text does not paint in every browser. */}
        {dots ? (
          <span
            aria-hidden="true"
            data-koala-working-dots
            className="flex-none text-body-lg text-muted-foreground"
          >
            <span>.</span>
            <span>.</span>
            <span>.</span>
          </span>
        ) : null}
      </span>
      {detail ? (
        <span className="flex-none whitespace-nowrap text-body-sm text-muted-foreground tabular-nums">
          {detail}
        </span>
      ) : null}
    </div>
  );
}
