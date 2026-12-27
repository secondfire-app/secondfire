// What the rehearsal uses to talk to the invented install: Docker, SQL, and people with a browser.
import { spawnSync } from "node:child_process";
import http from "node:http";
import { DATABASE, HOST, NEW_SPELLING, newSpelling } from "./previous-install.mjs";

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function docker(args, { input, env, allowFailure = false, errors = false } = {}) {
  const result = spawnSync("docker", args, {
    encoding: "utf8",
    input,
    maxBuffer: 1 << 28,
    env: { ...process.env, ...env },
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !allowFailure)
    throw new Error(`docker ${args.slice(0, 4).join(" ")}: ${result.stderr.slice(-1500)}`);
  return `${result.stdout}${errors ? result.stderr : ""}`.trim();
}

/** SQL as the owner of the database. One array of texts for each row. */
export const sql = (project, text) =>
  docker(
    [
      ...["exec", "-i", `${project}-postgres-1`, "psql", "-XqAt", "-F", "\t"],
      ...["-v", "ON_ERROR_STOP=1", "-U", "rakazo", "-d", DATABASE],
    ],
    { input: text },
  )
    .split("\n")
    .filter(Boolean)
    .map((row) => row.split("\t"));

export const quote = (value) =>
  value === null || typeof value !== "string"
    ? String(value)
    : `E'${value.replaceAll("\\", "\\\\").replaceAll("'", "''")}'`;

/** Choices that migrations of the original product turn on for everybody. Any other change is a loss. */
const TURNED_ON = { "public.user": ["botEmailOwnerApprovals", "notificationSounds"] };

/** Columns that every start of the api writes again. */
const WRITTEN_AT_START = { "public.deployment_settings": ["updatedAt"] };

const JOBS = ["graphile_worker._private_jobs", "graphile_worker._private_job_queues"];
/** What the worker writes when nobody asks: it turns off a computer that was idle for ten minutes. */
const WRITTEN_BY_WORKER = [
  "public.computers",
  "public.computer_runs",
  "public.events",
  "public.threads",
];

/**
 * Rows and content of every table of the app and of the job queue. With an earlier snapshot, only
 * the columns that it has are read, so a new column does not hide a lost value. The first snapshot
 * holds the value that TURNED_ON columns must have later.
 */
export function snapshot(project, earlier) {
  const columns = sql(
    project,
    `SELECT n.nspname, c.relname, string_agg(a.attname, ',' ORDER BY a.attname)
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     WHERE n.nspname IN ('public', 'graphile_worker') AND c.relkind IN ('r', 'p')
       AND NOT c.relispartition AND c.relname <> '_prisma_migrations' GROUP BY 1, 2`,
  );
  const tables = {};
  const queries = columns.map(([schema, table, list]) => {
    const key = newSpelling(`${schema}.${table}`);
    const known = earlier?.[key]?.columns;
    const read = list
      .split(",")
      .filter((name) => !WRITTEN_AT_START[key]?.includes(name))
      .filter((name) => !known || known.includes(newSpelling(name)));
    tables[key] = { columns: read.map(newSpelling).sort() };
    const row = read
      .sort((a, b) => (newSpelling(a) < newSpelling(b) ? -1 : 1))
      .map((name) =>
        !earlier && TURNED_ON[key]?.includes(name)
          ? "'true'"
          : `coalesce(${NEW_SPELLING(`"${name}"::text`)}, '<null>')`,
      );
    return `SELECT ${quote(key)}, count(*), coalesce(md5(string_agg(d, '' ORDER BY d)), '')
      FROM (SELECT md5(concat_ws('|', ${row.join(", ") || "''"})) AS d
        FROM "${schema}"."${table}") AS rows`;
  });
  // The last line loses its final tab, and with it the empty digest of a table without rows.
  for (const [key, count, digest = ""] of sql(project, `${queries.join("\nUNION ALL ")};`))
    Object.assign(tables[key], { count: Number(count), digest });
  return tables;
}

/**
 * Tables that lost or changed something between two snapshots. While the worker was on, its jobs
 * can be done, and the tables that it writes only have to keep their rows.
 */
export function differences(before, after, { worker = false } = {}) {
  return Object.entries(before).flatMap(([table, old]) => {
    const now = after[table];
    if (!now) return [`${table} is gone`];
    const lost = old.columns.filter((name) => !now.columns.includes(name));
    if (lost.length) return [`${table} lost ${lost.join(", ")}`];
    // Stopping releases temporary leases. The independent leases_fence_seq keeps advancing.
    if (table === "public.leases") return [];
    if (worker && JOBS.includes(table)) return [];
    if (worker && WRITTEN_BY_WORKER.includes(table) && now.count >= old.count) return [];
    if (old.count !== now.count) return [`${table} had ${old.count} rows, now ${now.count}`];
    return old.digest === now.digest ? [] : [`${table} has other values`];
  });
}

/** Asks one port of this machine, as the front door's visitors do. Never follows a redirect. */
export function request(port, method, url, { headers = {}, body, timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      { host: "127.0.0.1", port, method, path: url, headers: { host: HOST, ...headers }, timeout },
      (response) => {
        const parts = [];
        response.on("data", (part) => parts.push(part));
        response.on("error", reject);
        response.on("end", () => {
          const bytes = Buffer.concat(parts);
          let data;
          try {
            data = JSON.parse(bytes.toString("utf8"));
          } catch {}
          resolve({ status: response.statusCode, headers: response.headers, bytes, data });
        });
      },
    );
    outgoing.on("timeout", () => outgoing.destroy(new Error(`${method} ${url} took too long`)));
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

/**
 * One person's browser: cookies and nothing else. Without a sign-in it is a stranger. An account
 * with an `address` enters from there, and every other one from the address of the site.
 */
export class Person {
  cookies = new Map();

  constructor(install, account) {
    this.install = install;
    this.account = account;
  }

  async call(method, url, { json, body, space, headers = {}, origin, timeout } = {}) {
    // With the front door stopped, the stack is asked directly, as a front door would.
    const { door, stack } = this.install;
    const address = this.account?.address ?? `https://${HOST}`;
    const response = await request(door ?? stack, method, url, {
      timeout,
      body: json === undefined ? body : JSON.stringify(json),
      headers: {
        host: new URL(address).host,
        // A browser names the origin when it writes, not when it reads its own site.
        ...(origin || method !== "GET" ? { origin: origin ?? address } : {}),
        accept: "application/json",
        ...(json === undefined ? {} : { "content-type": "application/json" }),
        ...(space ? { "x-rakazo-space-id": space } : {}),
        ...(this.cookies.size
          ? { cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ") }
          : {}),
        ...(door ? {} : { "x-forwarded-proto": "https" }),
        ...headers,
      },
    });
    for (const line of response.headers["set-cookie"] ?? []) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
      if (value && !/max-age=0(;|$)/i.test(line)) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    return response;
  }

  async ok(method, url, options) {
    const { status, data, bytes } = await this.call(method, url, options);
    if (status < 200 || status > 299)
      throw new Error(`${method} ${url}: ${status} ${bytes.toString("utf8").slice(0, 300)}`);
    return data;
  }

  async rpc(procedure, input, { space, timeout } = {}) {
    const json = input === undefined ? {} : { json: input };
    return (await this.ok("POST", `/rpc/${procedure}`, { json, space, timeout }))?.json;
  }

  /** The app's own routes, whose address changed with the name. */
  app(method, url, { space, json } = {}) {
    return this.ok(method, `${this.install.api}${url}`, { space, json });
  }

  async signIn() {
    const { email, password } = this.account;
    await this.ok("POST", "/api/auth/sign-in/email", { json: { email, password } });
    const session = await this.ok("GET", "/api/auth/get-session");
    if (session?.user?.email !== email) throw new Error("The session is not of this person");
    return session.user;
  }
}
