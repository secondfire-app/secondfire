import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { createInterface } from "node:readline";
import type { FreefallProposal } from "@secondfire/contracts";

type Decision = FreefallProposal["verdict"];
type Session =
  | { permission: "preview" }
  | { permission: "once"; expected: Decision; press: (signal: AbortSignal) => Promise<boolean> };

function stop(): never {
  throw new Error("Freefall session interrupted.");
}

/** One child and one private WebSocket pair per step. No shell, TCP server, user profile or model credentials. */
export async function exchange(
  directory: string,
  label: string,
  jpeg: Buffer,
  session: Session,
  signal: AbortSignal,
) {
  const lifetime = AbortSignal.any([signal, AbortSignal.timeout(14_000)]);
  lifetime.throwIfAborted();
  const windows = process.platform === "win32";
  const python = path.join(directory, "python", windows ? "python.exe" : "bin/python3.13");
  const child = spawn(python, ["-I", "-B", "-S", path.join(directory, "bridge.py")], {
    cwd: directory,
    windowsHide: true,
    stdio: ["pipe", "pipe", "ignore"],
    env: windows ? { SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP } : {},
    signal: lifetime,
    killSignal: "SIGKILL",
  });
  const closed = once(child, "close").then(
    ([code]) => code,
    () => null,
  );
  const abort = () => child.kill("SIGKILL");
  child.stdin.on("error", abort);
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let posted = false;
  let result: Decision | "verified" | undefined;
  try {
    child.stdin.write(
      `${JSON.stringify({
        label,
        jpeg: jpeg.toString("base64"),
        permission: session.permission,
        expected: session.permission === "preview" ? null : session.expected,
      })}\n`,
    );
    for await (const line of lines) {
      lifetime.throwIfAborted();
      if (result || line.length > 128) stop();
      if (session.permission === "preview") {
        if (line === '{"status":"proposal","verdict":"allow"}') result = "allow";
        else if (line === '{"status":"proposal","verdict":"confirm"}') result = "confirm";
        else stop();
      } else if (!posted && line === '{"status":"execute"}') {
        posted = true;
        const verified = await session.press(lifetime);
        child.stdin.end(`${JSON.stringify({ verified })}\n`);
        if (!verified) stop();
      } else if (posted && line === '{"status":"verified"}') result = "verified";
      else stop();
    }
    if (!result || (await closed) !== 0 || lifetime.aborted) stop();
    return result;
  } finally {
    lines.close();
    if (child.exitCode === null) abort();
  }
}
