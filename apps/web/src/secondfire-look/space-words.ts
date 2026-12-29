import { i18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import { spaceLabel } from "@secondfire/secondfire-brand/look";
import { newLookShown } from "./look-shown";

/** Italian keeps the product name unchanged in the plural. */
export function spaceSettingsWords() {
  if (!newLookShown() || i18n.locale !== "it") return null;
  return {
    label: spaceLabel,
    description: t`${spaceLabel}s keep work apart. Bots, chats, memory and computers never cross between them.`,
    create: t`New private ${spaceLabel}`,
  };
}

/** The frame opens the existing creation dialog. Leave its original wording in the old look. */
export function newSpaceWords() {
  if (!newLookShown()) return null;
  return {
    title: t`New ${spaceLabel}`,
    create: t`Create ${spaceLabel}`,
    items: t`What can this ${spaceLabel} use?`,
    failed: t`Could not create ${spaceLabel}`,
  };
}
