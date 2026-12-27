import type { ChildProcess } from "node:child_process";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { connect, createServer } from "node:net";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, vi } from "vitest";
import { startThere, stateThere } from "./measure.js";

export const docker = (...args: string[]) =>
  execFileSync("docker", args, { encoding: "utf8" }).trim();

/** Where a computer finds this machine: the invented sites are here, and no computer is part of them. */
export const ADDRESS = process.env.RUN_PILOT_COMPUTER_DOCKER === "1" ? gateway() : "";
/** Another address of this machine, where the invented company is. */
const COMPANY = Object.values(networkInterfaces())
  .flatMap((all) => all ?? [])
  .find(
    ({ family, internal, address }) => family === "IPv4" && !internal && address !== ADDRESS,
  )?.address;
function gateway() {
  return docker("network", "inspect", "bridge", "--format", "{{(index .IPAM.Config 0).Gateway}}");
}
export const PLACE = { run: [], address: ADDRESS };
export const MAIL = `https://${ADDRESS}:8792`;
/** The same mail, for people only: no saved login is for it. */
export const BY_HAND = `https://${ADDRESS}:8793`;
export const PASSWORD = "Invented/word + 7 keys";
export const CODE = "Invented-code-7391";
export const IMAGE = "rakazo/computer:invented-mail";
type MailState = {
  logins: boolean[];
  codes: boolean[];
  sent: Array<Record<string, string>>;
  receipt: string;
  /** The titles of the pages by hand, as each was there. */
  shown: string[];
  keys: number;
  /** Whether each visit to the other company came with its cookie. */
  company: boolean[];
};

/** Mail with a sign-in, and an image of the computer whose browser trusts the certificate made for it. */
export async function openMail(dataDir: string) {
  const [key, folder] = [randomUUID(), await mkdtemp(path.join(dataDir, "mail-"))];
  const file = (name: string) => path.join(folder, name);
  execFileSync(
    "openssl",
    [
      ...["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=invented"],
      ...[
        "-addext",
        `subjectAltName=IP:${ADDRESS},IP:${COMPANY}`,
        "-keyout",
        file("key"),
        "-out",
        file("cert"),
      ],
    ],
    { stdio: "pipe" },
  );
  const [secret, certificate] = [
    await readFile(file("key"), "utf8"),
    await readFile(file("cert"), "utf8"),
  ];
  await writeFile(file("mail.pem"), secret + certificate, { mode: 0o600 });
  const bytes = certificate.replace(/-----[^-]+-----|\s/g, "");
  const image = await mkdtemp(path.join(dataDir, "image-"));
  await writeFile(path.join(image, "mail.json"), JSON.stringify({ CACertificates: [bytes] }));
  const places = ["/etc/opt/chrome", "/etc/chromium"].map(
    (place) => `COPY --chmod=644 mail.json ${place}/policies/managed/invented-mail.json`,
  );
  await writeFile(
    path.join(image, "Dockerfile"),
    ["FROM rakazo/computer:local", ...places, ""].join("\n"),
  );
  docker("build", "--quiet", "--tag", IMAGE, image);
  await startThere(
    [],
    "./mail.py",
    [ADDRESS, 8792, key, PASSWORD, file("mail.pem"), COMPANY!, CODE],
    {
      url: `${MAIL}/ready/state`,
      key,
    },
  );
  return (job: string) => stateThere<MailState>([], `${MAIL}/${job}/state`, key);
}

/** The supervisor as a server runs it: a process of its own, which can end at any moment. */
export async function openSupervisor() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  await new Promise((done) => probe.close(done));
  const folder = fileURLToPath(new URL("../../../../infra/sandboxes/supervisor/", import.meta.url));
  let process_: ChildProcess;
  let said = "";
  const start = async (more: NodeJS.ProcessEnv = {}) => {
    process_ = spawn(process.execPath, ["--import", "tsx", path.join(folder, "src/index.ts")], {
      cwd: folder,
      env: { ...process.env, SUPERVISOR_PORT: String(port), ...more },
      stdio: ["ignore", "pipe", "pipe"],
    });
    process_.stderr!.pipe(process.stderr, { end: false });
    for (const stream of [process_.stdout!, process_.stderr!])
      stream.on("data", (chunk) => {
        said += chunk;
      });
    await vi.waitFor(async () => expect(await answers("127.0.0.1", port)).toBe(true), {
      timeout: 60_000,
      interval: 200,
    });
  };
  const kill = async () => {
    const gone = once(process_, "exit");
    process_.kill("SIGKILL");
    await gone;
  };
  await start();
  return { url: `http://127.0.0.1:${port}`, start, kill, said: () => said };
}

/** Whether anything listens there, from this machine. */
export const answers = (host: string, port: number) =>
  new Promise<boolean>((done) => {
    const socket = connect({ host, port, timeout: 2_000 });
    const say = (yes: boolean) => {
      socket.destroy();
      done(yes);
    };
    socket.once("connect", () => say(true));
    socket.once("error", () => say(false)).once("timeout", () => say(false));
  });
