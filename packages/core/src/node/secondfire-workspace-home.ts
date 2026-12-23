export const LEGACY_WORKSPACE_HOME = "/home/rakazo";
export const MANAGED_WORKSPACE_HOME = "/home/.workspace";
/**
 * Names this home has had, one per line. compat-shim(after v0.40.0): a home from before the rename
 * keeps the former file, and the image goes on updating it in place.
 */
export const HOME_NAME_FILES = [
  ".config/secondfire-desktop-home-names",
  ".config/koala-desktop-home-names",
] as const;
/** The home's last path, from images that kept no list of names. */
export const HOME_PATH_FILES = [
  ".config/secondfire-desktop-home",
  ".config/koala-desktop-home",
] as const;

/** Match only an absolute home prefix. Relative workspace folders keep their names. */
export function managedHomePrefix(value: string): string | undefined {
  const portable = value.replaceAll("\\", "/");
  return /^\/home\/(?:\.workspace|[a-z][a-z0-9-]{0,31})(?=\/|$)/.exec(portable)?.[0];
}

export async function resolveManagedHomePath(
  value: string,
  isAlias: (prefix: string) => Promise<boolean>,
): Promise<string> {
  const prefix = managedHomePrefix(value);
  if (!prefix) return value;
  if (
    prefix !== LEGACY_WORKSPACE_HOME &&
    prefix !== MANAGED_WORKSPACE_HOME &&
    !(await isAlias(prefix))
  ) {
    return value;
  }
  return LEGACY_WORKSPACE_HOME + value.slice(prefix.length);
}

export function managedHomeAliasCommand(prefix: string): string[] {
  return [
    "sh",
    "-c",
    [
      "if [ -d /home/.workspace ]; then",
      '  [ "$1" -ef /home/.workspace ] || { [ ! -e "$1" ] && [ ! -L "$1" ] &&',
      `    grep -Fxqs -- "$2" ${HOME_NAME_FILES.map((file) => `/home/.workspace/${file}`).join(" ")}; }`,
      "else",
      '  [ "$1" -ef /home/rakazo ]',
      "fi",
    ].join("\n"),
    "workspace-home",
    prefix,
    prefix.slice("/home/".length),
  ];
}
