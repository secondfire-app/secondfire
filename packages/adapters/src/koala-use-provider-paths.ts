import { realpath, rm } from "node:fs/promises";
import path from "node:path";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import { normalizeWorkspacePath } from "./computers/screens/computer-support.js";

export const KOALA_USE_RESOLVER_ERROR =
  "Private file isolation could not verify the computer workspace root. Private requests need a native resolver or Python 3; common requests need the provider realpath tool.";

export const KOALA_USE_REALPATH_PROGRAM = `# koala-use-files
import json,os,sys
root=os.path.realpath(os.getcwd())
if root!=os.path.realpath(sys.argv[2]): raise RuntimeError('Wrong workspace root')
result=[]
for value in json.loads(sys.argv[1]):
    target=os.path.realpath(os.path.join(root,value))
    result.append(os.path.relpath(target,root) if os.path.commonpath([root,target])==root else None)
print(json.dumps(result))
`;
const COMMON_PROGRAM = `# koala-use-files-common
set -eu
root=$(pwd -P)
expected=$(realpath -e -- "$1")
[ "$root" = "$expected" ] || exit 42
shift
for value do
  target=$(realpath -m -- "$root/$value")
  case "$target" in
    "$root") printf 'y\\0';;
    "$root"/*) printf 'y%s\\0' "\${target#"$root"/}";;
    *) printf 'n\\0';;
  esac
done
`;
const ROOTS: Record<string, string> = {
  docker: "/home/rakazo",
  railway: "/home/rakazo",
  kubernetes: "/home/rakazo",
  incus: "/home/rakazo",
  "local-vm": "/home/rakazo",
  e2b: "/home/user/rakazo-home",
  novita: "/home/user/rakazo-home",
  instabox: "/home/user/rakazo-home",
  boat: "/home/user/rakazo-home",
  boxd: "/home/boxd/rakazo-home",
  createos: "/home/desktop/rakazo-home",
};
export type KoalaUseResolveOptions = { common?: boolean };
const REMOVE_PROGRAM = `# koala-use-files-remove
import json,os,sys,shutil
root=os.path.realpath(os.getcwd())
if root!=os.path.realpath(sys.argv[2]): raise RuntimeError('Wrong workspace root')
for value in json.loads(sys.argv[1]):
    if '..' in value.split('/') or '.koala-use' not in value.split('/') or os.path.isabs(value): raise ValueError('Invalid private folder')
    target=os.path.join(root,value)
    parent=os.path.dirname(target)
    if os.path.realpath(parent)!=parent: raise ValueError('Invalid private parent')
    if os.path.isdir(target) and not os.path.islink(target): shutil.rmtree(target)
    else:
        try: os.unlink(target)
        except FileNotFoundError: pass
`;

export async function koalaUseRemoveProviderFiles(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
) {
  if (provider.koalaRemoveWorkspaceFiles)
    return provider.koalaRemoveWorkspaceFiles(computer, paths, context);
  return koalaUseRemoveCommandFiles(provider, computer, paths, context);
}
export async function koalaUseRemoveCommandFiles(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
  root?: string,
) {
  root ??= ROOTS[computer.kind] ?? (await provider.environment?.(computer, context))?.home;
  if (!root) throw new Error(KOALA_USE_RESOLVER_ERROR);
  await output(provider, computer, context, [
    "python3",
    "-c",
    REMOVE_PROGRAM,
    JSON.stringify(paths),
    root,
  ]);
}

async function output(
  provider: SandboxProvider,
  computer: ComputerRef,
  context: AdapterContext,
  argv: string[],
) {
  let text = "";
  let success = false;
  for await (const event of provider.execute(
    computer,
    { argv, cwd: "/", timeoutMs: 10_000 },
    context,
  )) {
    if (event.type === "stdout") text += event.data;
    if (text.length > 1_000_000) throw new Error(KOALA_USE_RESOLVER_ERROR);
    if (event.type === "exit") success = event.code === 0;
  }
  if (!success) throw new Error(KOALA_USE_RESOLVER_ERROR);
  return text;
}

export async function koalaUseResolveProviderPaths(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
  options?: KoalaUseResolveOptions,
) {
  if (provider.koalaResolveWorkspacePaths)
    return provider.koalaResolveWorkspacePaths(computer, paths, context, options);
  return koalaUseResolveCommandPaths(provider, computer, paths, context, options);
}

/** One fixed command, explicit workspace root, and arguments never interpolated into shell code. */
export async function koalaUseResolveCommandPaths(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
  options?: KoalaUseResolveOptions,
  root?: string,
) {
  if (!paths.length) return [];
  root ??= ROOTS[computer.kind] ?? (await provider.environment?.(computer, context))?.home;
  if (!root) throw new Error(KOALA_USE_RESOLVER_ERROR);
  const text = await output(
    provider,
    computer,
    context,
    options?.common
      ? ["sh", "-c", COMMON_PROGRAM, "koala-use-paths", root, ...paths]
      : ["python3", "-c", KOALA_USE_REALPATH_PROGRAM, JSON.stringify(paths), root],
  );
  let parsed: unknown;
  try {
    parsed = options?.common
      ? text
          .split("\0")
          .slice(0, -1)
          .map((value) => (value.startsWith("y") ? value.slice(1) : value === "n" ? null : false))
      : JSON.parse(text);
  } catch {
    throw new Error(KOALA_USE_RESOLVER_ERROR);
  }
  if (
    !Array.isArray(parsed) ||
    parsed.length !== paths.length ||
    parsed.some((value) => value !== null && typeof value !== "string")
  )
    throw new Error(KOALA_USE_RESOLVER_ERROR);
  return parsed as Array<string | null>;
}

/** Node's realpath handles existing parents; a missing final component is safe for a new write. */
export async function koalaUseResolveLocalPaths(home: string, paths: string[]) {
  const root = await realpath(home);
  return Promise.all(
    paths.map(async (value) => {
      let candidate = path.join(root, normalizeWorkspacePath(value));
      const suffix: string[] = [];
      for (;;) {
        try {
          candidate = path.join(await realpath(candidate), ...suffix);
          break;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT" || candidate === root) return null;
          suffix.unshift(path.basename(candidate));
          candidate = path.dirname(candidate);
        }
      }
      const relative = path.relative(root, candidate);
      return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
        ? null
        : relative.split(path.sep).join("/");
    }),
  );
}
export async function koalaUseRemoveLocalPaths(home: string, paths: string[]) {
  const root = await realpath(home);
  for (const value of paths) {
    const clean = normalizeWorkspacePath(value);
    if (!clean.split("/").includes(".koala-use")) throw new Error("Invalid private folder");
    const target = path.join(root, clean);
    const parent = await realpath(path.dirname(target)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (!parent) continue;
    if (parent !== path.dirname(target)) throw new Error("Invalid private folder");
    await rm(target, { recursive: true, force: true });
  }
}

/** Wuying has native PowerShell but no guaranteed Python; reject reparse points before touching a path. */
export async function koalaUseResolveWindowsPaths(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
  root: string,
) {
  const clean = paths.map(normalizeWorkspacePath);
  const data = Buffer.from(JSON.stringify({ root, paths: clean })).toString("base64");
  const script = `$ErrorActionPreference='Stop'
$inputData=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}'))|ConvertFrom-Json
if (-not [string]::Equals((Get-Location).ProviderPath,$inputData.root,[StringComparison]::OrdinalIgnoreCase)) { throw 'Wrong workspace root' }
$result=@(foreach ($value in $inputData.paths) {
  $current=$inputData.root; $safe=$true
  foreach ($segment in $value.Split('/')) {
    if (-not $segment) { continue }
    $current=Join-Path $current $segment
    if ((Test-Path -LiteralPath $current) -and ((Get-Item -Force -LiteralPath $current).Attributes -band [IO.FileAttributes]::ReparsePoint)) { $safe=$false; break }
  }
  $safe
})
ConvertTo-Json -Compress -InputObject $result`;
  const text = await output(provider, computer, context, [
    "powershell.exe",
    "-NoProfile",
    "-NonInteractive",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ]);
  const result: unknown = JSON.parse(text);
  if (
    !Array.isArray(result) ||
    result.length !== clean.length ||
    result.some((value) => typeof value !== "boolean")
  )
    throw new Error(KOALA_USE_RESOLVER_ERROR);
  return clean.map((value, index) => (result[index] ? value : null));
}

export async function koalaUseRemoveWindowsPaths(
  provider: SandboxProvider,
  computer: ComputerRef,
  paths: string[],
  context: AdapterContext,
  root: string,
) {
  const resolved = await koalaUseResolveWindowsPaths(provider, computer, paths, context, root);
  if (resolved.some((value) => value === null || !value.split("/").includes(".koala-use")))
    throw new Error("Invalid private folder");
  const data = Buffer.from(JSON.stringify({ root, paths: resolved })).toString("base64");
  const script = `$ErrorActionPreference='Stop'
$inputData=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}'))|ConvertFrom-Json
if (-not [string]::Equals((Get-Location).ProviderPath,$inputData.root,[StringComparison]::OrdinalIgnoreCase)) { throw 'Wrong workspace root' }
function RemovePrivateTree([string]$target) {
  if (-not (Test-Path -LiteralPath $target)) { return }
  $attributes=[IO.File]::GetAttributes($target)
  if ($attributes -band [IO.FileAttributes]::Directory) {
    if (-not ($attributes -band [IO.FileAttributes]::ReparsePoint)) {
      foreach ($child in [IO.Directory]::GetFileSystemEntries($target)) { RemovePrivateTree $child }
    }
    [IO.Directory]::Delete($target,$false)
  } else { [IO.File]::Delete($target) }
}
foreach ($value in $inputData.paths) { RemovePrivateTree (Join-Path $inputData.root $value) }`;
  await output(provider, computer, context, [
    "powershell.exe",
    "-NoProfile",
    "-NonInteractive",
    "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64"),
  ]);
}
