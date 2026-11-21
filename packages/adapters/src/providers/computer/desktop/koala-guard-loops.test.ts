import { describe, expect, it } from "vitest";
import { protectedComputerLifecycleRefusal } from "./desktop-command-guard.js";

/**
 * Koala fork, revisione della chat del Coordinatore (21/11/2026): the desktop-protection guard
 * refused two ordinary commands, «unresolved variable $f» for a loop over the chat's logos
 * (07:31) and «browser profile path» for a headless screenshot with its own new profile (08:08).
 * The real protection stays: lifecycle commands and the desktop's own browser profile.
 */
describe("desktop-protection guard on ordinary commands", () => {
  it.each([
    'for f in a.png b.png; do identify "$f"; done',
    "for f in cmwq3a0re.png cmwq3a0y4.png; do echo == $f; convert $f -format x info:; done",
    'for f in *.png; do convert "$f" -resize 200x200 "small-$f"; done',
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell command, not a template.
    "for name in uno due\ndo\n  echo ${name}\ndone",
    "chromium --headless --no-sandbox --user-data-dir=/tmp/koala-design-review-large --window-size=1440,980 --screenshot=homepage-desktop.png homepage.html",
    "chromium --headless --user-data-dir /tmp/prova-screenshot --screenshot=x.png page.html",
  ])("runs %s", (command) => {
    expect(protectedComputerLifecycleRefusal(command)).toBeUndefined();
  });

  it.each([
    ["for c in pkill; do $c chromium; done", "protected command pkill"],
    ['for d in ~/.browser-profiles/*; do rm -rf "$d"; done', "browser profile path"],
    ["for f in *; do $f; done; pkill chromium", "protected command pkill"],
    ['for f in $(ls); do echo "$f"; done', "command substitution"],
    ['for f in "$HOME"/x; do echo "$f"; done', "unresolved variable $f"],
    ['ls | while read f; do echo "$f"; done', "unresolved variable $f"],
    ["chromium --user-data-dir=/home/rakazo/.browser-profiles/chromium", "browser profile path"],
    ["chromium --user-data-dir=/tmp/rakazo/profile", "browser profile path"],
    ["chromium --user-data-dir=/tmp/../home/rakazo/x", "browser profile path"],
    ["chromium --user-data-dir=profile", "browser profile path"],
    ['chromium --user-data-dir="$PROFILE"', "unresolved variable $PROFILE"],
  ])("still refuses %s", (command, reason) => {
    expect(protectedComputerLifecycleRefusal(command)).toBe(reason);
  });
});
