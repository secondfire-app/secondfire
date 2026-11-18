import type { KoalaAppearance } from "@rakazo/contracts";
import { KOALA_ONLY_AVATARS } from "@rakazo/contracts";
import { Rect } from "react-native-svg";
import type { SeatArt } from "./thread/header/group-seats";
import { KoalaArtwork } from "./koala-avatar";

export type KoalaSeatMember = {
  botId?: string;
  name?: string;
  color: string;
  koalaAppearance?: KoalaAppearance;
};

/** The still artwork needs no animation hooks or per-seat clock. */
export function koalaSeatArt(member: KoalaSeatMember): SeatArt | undefined {
  if (!KOALA_ONLY_AVATARS) return undefined;
  return {
    box: [0, 0, 56],
    outline: (paint) => <Rect width={56} height={56} rx={12} {...paint} />,
    face: (
      <KoalaArtwork
        color={member.color}
        identity={member.botId ?? member.name}
        koalaAppearance={member.koalaAppearance}
      />
    ),
  };
}
