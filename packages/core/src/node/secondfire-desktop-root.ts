/** Runtime files of a computer's screens. They live in /tmp and are rebuilt at every boot. */
export const DESKTOP_ROOT = "/tmp/secondfire-desktop";

// compat-shim(after v0.40.0): computers and servers from before the rename use the former name.
const FORMER_NAME = "koala";

/**
 * Both runtime names as one private folder. Older images and servers create the former name with
 * `mkdir -p` at any moment, so it is the real folder and the current name is always a link to it:
 * no order of start can split them. A folder or link that is not ours, or a second real folder,
 * is refused and left as found. The image runs the same steps at boot
 * (`infra/sandboxes/computer/secondfire-desktop/desktop-root.sh`).
 */
export const DESKTOP_ROOT_SCRIPT = `desktop_root=${DESKTOP_ROOT}
desktop_former="\${desktop_root%/*}/${FORMER_NAME}-desktop"
desktop_refuse() {
  echo "$1 is not this computer's own desktop folder. Its files were left as found. Recreate the computer: a restart keeps this folder" >&2
  exit 1
}
mkdir -m 700 "$desktop_former" 2>/dev/null || [ -d "$desktop_former" ] || desktop_refuse "$desktop_former"
[ -n "$(find "$desktop_former" -prune -type d -user "$(id -u)")" ] || desktop_refuse "$desktop_former"
[ -L "$desktop_root" ] || python3 -I -c 'import os, sys
try: os.symlink(sys.argv[1], sys.argv[2])
except FileExistsError: pass' "$desktop_former" "$desktop_root" || desktop_refuse "$desktop_root"
[ -n "$(find "$desktop_root" -prune -type l -user "$(id -u)")" ] || desktop_refuse "$desktop_root"
[ "$(readlink "$desktop_root")" = "$desktop_former" ] || desktop_refuse "$desktop_root"
chmod 700 "$desktop_former" || desktop_refuse "$desktop_former"`;

/**
 * Starts every desktop command. `$desktop_files` is where the image keeps its desktop files, under
 * the former name on an older image.
 */
export function locateDesktopCommand(): string {
  return [
    "desktop_files=/opt/secondfire-desktop",
    `[ -d "$desktop_files" ] || desktop_files=/opt/${FORMER_NAME}-desktop`,
    DESKTOP_ROOT_SCRIPT,
  ].join("\n");
}

/**
 * Runs `read` only on a computer that already has a desktop folder. No folder is ordinary; a refused
 * one ends the whole command, so nothing goes on with a fallback such as an inherited display.
 */
export function readDesktopCommand(read: string): string {
  const exists = [DESKTOP_ROOT, `/tmp/${FORMER_NAME}-desktop`]
    .map((name) => `[ -e ${name} ] || [ -L ${name} ]`)
    .join(" || ");
  return `if ${exists}; then\n${locateDesktopCommand()}\n${read}\nfi`;
}

/**
 * For `pgrep -f`: a process keeps the folder name it was started with, so a server must also find
 * the viewers, terminals and gateways an earlier release left running.
 */
export function eitherDesktopRoot(pattern: string): string {
  return pattern.replaceAll(`${DESKTOP_ROOT}/`, `(${DESKTOP_ROOT}|/tmp/${FORMER_NAME}-desktop)/`);
}

function installedPaths(name: string) {
  return [`/usr/local/bin/secondfire-${name}`, `/usr/local/bin/${FORMER_NAME}-${name}`] as const;
}

/** Boots the computer image, under its former command name on an older image. */
export function imageBootCommand(): string[] {
  const [current, former] = installedPaths("computer");
  // No quotes inside: a provider may split its entrypoint from one string.
  return ["/bin/sh", "-c", `[ -x ${current} ] && exec ${current}; exec ${former}`];
}

/** The image's page browser, under its former name on an older image. Arguments follow. */
export function imagePageBrowserCommand(): string[] {
  return [
    "/bin/sh",
    "-c",
    'current=$1 former=$2; shift 2; [ -x "$current" ] && exec "$current" "$@"; exec "$former" "$@"',
    "page-browser",
    ...installedPaths("page-browser"),
  ];
}
