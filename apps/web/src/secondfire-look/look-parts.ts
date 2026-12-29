import { bestEffort } from "@secondfire/logging/best-effort";
import { importChunk, lazyComponent } from "../lib/platform/preload-recovery";
import { newLookShown } from "./look-shown";

const pieces = () => import("./look-pieces");

/** The new look's own code, which someone who never turns it on does not download. */
export const LookFrame = lazyComponent(() => pieces().then((module) => module.LookFrame));
export const BarSetting = lazyComponent(() => pieces().then((module) => module.BarSetting));
export const HomePage = lazyComponent(() => pieces().then((module) => module.HomePage));

export const ReviewFiles = lazyComponent(() => pieces().then((module) => module.ReviewFiles));
export const MessageFiles = lazyComponent(() => pieces().then((module) => module.MessageFiles));
export const RequestFace = lazyComponent(() => pieces().then((module) => module.RequestFace));

/** Downloads it ahead of the switch, so turning the look on never shows an empty window. */
export function loadLook() {
  return importChunk(pieces);
}

if (newLookShown()) void bestEffort("load the new look", loadLook());
