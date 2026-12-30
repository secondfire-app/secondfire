import type { AdapterContext } from "@secondfire/adapter-kit";

type Args = Record<string, unknown>;
type Prepare = (
  tool: string,
  args: Args,
  context: AdapterContext,
  found?: string[],
) => Promise<Args>;

/** Uploads the computer files of the calls and puts in their arguments what stands for each. */
export async function uploadChecked<Call extends { tool: string; args: Args }>(
  prepare: Prepare,
  calls: readonly Call[],
  context: AdapterContext,
  accountOf: (call: Call) => string | undefined,
) {
  const checked = await checkedFiles(prepare, calls, context, accountOf);
  for (const call of calls) call.args = await prepare(call.tool, call.args, checked);
}

/**
 * The context to upload the computer files of these calls with, for a call that has to be
 * confirmed. Every file is read here and the check runs on those bytes before the first upload.
 * The upload then gets the very same bytes: no file is read twice.
 */
async function checkedFiles<Call extends { tool: string; args: Args }>(
  prepare: Prepare,
  calls: readonly Call[],
  context: AdapterContext,
  accountOf: (call: Call) => string | undefined,
): Promise<AdapterContext> {
  const { confirmCall, readComputerFile: read } = context;
  if (!confirmCall || !read) return context;
  const paths: string[] = [];
  for (const { tool, args } of calls) await prepare(tool, args, context, paths);
  if (!paths.length) return context;
  const files: { path: string; file: Awaited<ReturnType<typeof read>> }[] = [];
  for (const path of paths) files.push({ path, file: await read(path) });
  for (const call of calls) await confirmCall(accountOf(call), "upload");
  return {
    ...context,
    readComputerFile: async (path) => {
      const next = files.shift();
      if (next?.path !== path) throw new Error(`${path} was not checked before its upload`);
      return next.file;
    },
  };
}
