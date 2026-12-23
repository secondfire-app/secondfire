/** Runtime files of a computer's screens. They live in /tmp and are rebuilt at every boot. */
export const DESKTOP_ROOT = "/tmp/secondfire-desktop";

// compat-shim(after v0.40.0): computers and servers from before the rename use the former name.
const FORMER_NAME = "koala";

/**
 * Starts every desktop command. `$desktop_files` is where the image keeps its desktop files, under
 * the former name on an older image. Then it makes both runtime names one folder, so locks, screen
 * slots and control tokens stay shared whichever release started the computer. A real folder under
 * the former name keeps its files and gets a link.
 * `infra/sandboxes/computer/secondfire-desktop/desktop-root.sh` does the same at boot.
 */
export function locateDesktopCommand(): string {
  return [
    "desktop_files=/opt/secondfire-desktop",
    `[ -d "$desktop_files" ] || desktop_files=/opt/${FORMER_NAME}-desktop`,
    `desktop_root=${DESKTOP_ROOT}`,
    `desktop_former="\${desktop_root%/*}/${FORMER_NAME}-desktop"`,
    'if [ ! -e "$desktop_root" ] && [ -d "$desktop_former" ] && [ ! -L "$desktop_former" ]; then',
    '  ln -sn "$desktop_former" "$desktop_root" 2>/dev/null || true',
    "fi",
    'mkdir -p "$desktop_root"',
    'if [ ! -e "$desktop_former" ]; then ln -sn "$desktop_root" "$desktop_former" 2>/dev/null || true; fi',
  ].join("\n");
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
