import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { app } from "electron";

const dir = app.getPath("home") + "/.trial";
export const log = (line: string) => {
  try {
    appendFileSync(`${dir}/app.log`, `${new Date().toISOString()} ${app.getVersion()} ${line}\n`);
  } catch {}
};
interface Updater {
  state(): unknown;
  check(manual: boolean): Promise<unknown>;
  download(): Promise<unknown>;
}
export function control(updater: Updater, install: () => Promise<unknown>) {
  const flag = app.getPath("userData") + "/trial-profile";
  try {
    if (app.getVersion() === "0.44.1") writeFileSync(flag, "Alba");
    log(`start pid=${process.pid} profile=${readFileSync(flag, "utf8") === "Alba"}`);
  } catch { log(`start pid=${process.pid} profile=false`); }
  createServer(async (req, res) => {
    try {
      let out: unknown = "ok";
      if (req.url === "/state")
        out = { version: app.getVersion(), pid: process.pid, update: updater.state() };
      else if (req.url === "/check") out = await updater.check(true);
      else if (req.url === "/download") out = await updater.download();
      else if (req.url === "/install") out = await install();
      res.end(JSON.stringify(out ?? null));
      if (req.url === "/quit") app.quit();
    } catch (error) {
      res.statusCode = 500;
      res.end(String(error));
    }
  }).listen(8399, "127.0.0.1");
}
