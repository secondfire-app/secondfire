import { existsSync } from "node:fs";
import path from "node:path";
import type { MenuItemConstructorOptions } from "electron";
import { app, shell } from "electron";
import { t } from "../i18n.js";

// Only a locally packaged text file. The renderer cannot supply a path or a URL.
export function freefallNotices(): MenuItemConstructorOptions[] {
  if (!app.isPackaged) return [];
  const file = path.join(process.resourcesPath, "secondfire-freefall", "THIRD-PARTY-NOTICES.txt");
  if (!existsSync(file)) return [];
  return [{ label: t("Show Freefall licenses"), click: () => shell.showItemInFolder(file) }];
}
