import type { I18n } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { KOALA_USE_ARCHIVE_TITLE } from "@rakazo/contracts";

export function koalaUseArchiveTitle(title: string, i18n: I18n) {
  return title === KOALA_USE_ARCHIVE_TITLE ? i18n._(msg`Imported private archive`) : title;
}
