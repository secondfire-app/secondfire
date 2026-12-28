import { bestEffort } from "@secondfire/logging/best-effort";
import { importChunk, lazyComponent } from "../lib/platform/preload-recovery";
import { newLookShown } from "./look-shown";

const frame = () => import("./frame/look-frame");
const home = () => import("./home/home-page");

/** The new look's own code, which someone who never turns it on does not download. */
export const LookFrame = lazyComponent(() => frame().then((module) => module.LookFrame));
export const HomePage = lazyComponent(() => home().then((module) => module.HomePage));

/** Downloads it ahead of the switch, so turning the look on never shows an empty window. */
export function loadLook() {
  return importChunk(() => Promise.all([frame(), home()]));
}

if (newLookShown()) void bestEffort("load the new look", loadLook());
