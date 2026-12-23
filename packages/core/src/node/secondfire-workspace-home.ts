export const LEGACY_WORKSPACE_HOME = "/home/rakazo";
export const MANAGED_WORKSPACE_HOME = "/home/.workspace";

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
      '    grep -Fxq -- "$2" /home/.workspace/.config/koala-desktop-home-names; }',
      "else",
      '  [ "$1" -ef /home/rakazo ]',
      "fi",
    ].join("\n"),
    "workspace-home",
    prefix,
    prefix.slice("/home/".length),
  ];
}
