const WORKSPACE_HOME = "/home/rakazo";

/** Match only an absolute home prefix. Relative workspace folders keep their names. */
export function managedHomePrefix(value: string): string | undefined {
  const portable = value.replaceAll("\\", "/");
  return /^\/home\/[a-z][a-z0-9-]{0,31}(?=\/|$)/.exec(portable)?.[0];
}

export async function resolveManagedHomePath(
  value: string,
  run: (argv: ["test", string, "-ef", string]) => Promise<number>,
): Promise<string> {
  const prefix = managedHomePrefix(value);
  if (!prefix) return value;
  if (prefix !== WORKSPACE_HOME && (await run(["test", prefix, "-ef", WORKSPACE_HOME])) !== 0)
    return value;
  return WORKSPACE_HOME + value.slice(prefix.length);
}
