import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createRouterClient } from "@orpc/server";
import {
  koalaGateway,
  koalaIndexSpaceMemory,
  koalaKeeperModelResolver,
  PiAgentRuntime,
} from "@rakazo/adapters";
import { createDb, runAsSystem, runAsTenant } from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { KoalaKeeperDeps } from "./koala-memory-keeper.js";
import { KOALA_KEEPER_PURPOSE, runKoalaMemoryKeeper } from "./koala-memory-keeper.js";
import { koalaMemorySheetSources } from "./koala-memory-sheets-source.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

/**
 * Koala fork, custode della memoria, on PostgreSQL with the restricted login. Invented sheets of
 * two invented companies; the model is a loopback fixture behind the real runtime and the real
 * Koala Gateway.
 */
const MODEL = "custode-finto";
type Reply = (focus: string) => string;

/** A loopback chat-completions server: it answers from the focus sheet it is asked about. */
async function fakeModel(reply: () => Reply) {
  const requests: Array<{ model: string; messages: Array<{ role: string; content: unknown }> }> =
    [];
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as (typeof requests)[number];
      requests.push(body);
      const user = body.messages.findLast((message) => message.role === "user")?.content;
      const text = typeof user === "string" ? user : JSON.stringify(user ?? "");
      let focus = "";
      try {
        focus = (JSON.parse(text) as { focus?: { path?: string } }).focus?.path ?? "";
      } catch {}
      const emit = (delta: unknown, finish: string | null = null) =>
        response.write(
          `data: ${JSON.stringify({ id: "custode", object: "chat.completion.chunk", created: 0, model: MODEL, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`,
        );
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      emit({ role: "assistant" });
      emit({ content: reply()(focus) });
      emit({}, "stop");
      response.end("data: [DONE]\n\n");
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

async function sheet(root: string, path: string, content: string, when = new Date()) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), content);
  await utimes(join(root, path), when, when);
}
async function tree(root: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const walk = async (folder: string) => {
    for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path);
      else out[path] = await readFile(join(root, path), "utf8");
    }
  };
  await walk("");
  return out;
}

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala memory keeper with invented sheets on PostgreSQL",
  () => {
    let db: ReturnType<typeof createDb>;
    let a: KoalaPracticeCompany;
    let b: KoalaPracticeCompany;
    let sandbox: string;
    let root: string;
    let emulator: Awaited<ReturnType<typeof fakeModel>>;
    let reply: Reply = () => '{"findings":[]}';
    const created = vi.fn(async (_actor: unknown, input: { botId: string }) => ({
      check: { id: randomUUID(), botId: input.botId },
      ruleSaved: true,
    }));
    const saved = {
      models: process.env.RAKAZO_LOCAL_MODELS,
      url: process.env.RAKAZO_LOCAL_MODELS_URL,
      allowlist: process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST,
    };
    const rpc = (company: KoalaPracticeCompany, person: KoalaPracticePerson) =>
      createRouterClient(
        createRouter({
          prisma: db.prisma,
          env: { memorySheets: { directory: root, spaceId: a.spaceId } },
          koalaChecks: { create: created },
        } as unknown as RouterDeps),
        { context: { actor: koalaPracticeActor(company, person), sessionId: "custode" } },
      );
    const deps = (limits?: KoalaKeeperDeps["limits"]): KoalaKeeperDeps => ({
      prisma: db.prisma,
      memorySheets: { directory: root, spaceId: a.spaceId },
      limits,
      model: koalaKeeperModelResolver({
        prisma: db.prisma,
        runtime: new PiAgentRuntime({ gateway: koalaGateway(db.prisma) }),
        resolveConnectedModel: async (_scope, provider, id) => ({ provider, id }),
        candidates: () => [{ provider: "local", id: MODEL }],
      }),
    });
    const decisions = (company: KoalaPracticeCompany) =>
      runAsSystem(
        "test: registro del cancello",
        () =>
          db.prisma.$queryRaw<Array<{ id: string; outcome: string; purpose: string }>>`
          SELECT id, outcome, purpose FROM koala_model_decisions
          WHERE "spaceId" = ${company.spaceId} ORDER BY "createdAt", id`,
      );
    let day = 0;
    const nextDate = () => `2026-12-${String(++day).padStart(2, "0")}`;

    beforeAll(async () => {
      emulator = await fakeModel(() => reply);
      process.env.RAKAZO_LOCAL_MODELS = MODEL;
      process.env.RAKAZO_LOCAL_MODELS_URL = emulator.baseUrl;
      delete process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST;
      db = createDb(process.env.DATABASE_URL!);
      a = await seedKoalaPracticeCompany(db.prisma, "custode-a");
      b = await seedKoalaPracticeCompany(db.prisma, "custode-b");
      sandbox = await mkdtemp(join(tmpdir(), "koala-custode-"));
      root = join(sandbox, "memoria");
      await mkdir(root);
    });
    afterAll(async () => {
      process.env.RAKAZO_LOCAL_MODELS = saved.models;
      process.env.RAKAZO_LOCAL_MODELS_URL = saved.url;
      if (saved.allowlist === undefined) delete process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST;
      else process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST = saved.allowlist;
      await emulator?.close();
      await rm(sandbox, { recursive: true, force: true });
      await db?.pool.end();
    });

    it("is turned on only by the owner or an administrator, in Italian", async () => {
      await expect(rpc(a, "memberA").memoryKeeper.setEnabled({ enabled: true })).rejects.toThrow(
        /Solo il proprietario e gli amministratori/,
      );
      await expect(rpc(a, "guest").memoryKeeper.setEnabled({ enabled: true })).rejects.toThrow();
      const on = await rpc(a, "owner").memoryKeeper.setEnabled({ enabled: true });
      // The cleaning has its own switch, off until a person turns it on.
      expect(on).toMatchObject({
        available: true,
        enabled: true,
        cleaning: false,
        canManage: true,
      });
      expect(await rpc(a, "memberA").memoryKeeper.status()).toMatchObject({
        enabled: true,
        canManage: false,
        lastRun: null,
      });
      // The second company has no memory of sheets: the keeper still has its notes to clean.
      expect(await rpc(b, "owner").memoryKeeper.setEnabled({ enabled: true })).toMatchObject({
        available: true,
        enabled: true,
      });
    });

    it("fixes mechanical links and titles, and deletes an identical copy with a way back", async () => {
      const old = new Date("2026-11-01T10:00:00Z");
      await sheet(root, "README.md", "# Indice\n\n[Progetto](koalamanager/progetto.md)\n", old);
      await sheet(root, "koalamanager/progetto.md", "# Progetto inventato\n\nUn progetto.\n", old);
      await sheet(root, "legale/limiti-e-cautele.md", "# Limiti\n\nCautele inventate.\n", old);
      await sheet(
        root,
        "koalamanager/diario.md",
        [
          "# Diario inventato",
          "",
          "Rimandi scritti da un agente.",
          "",
          "- [[koalamanager/progetto.md|il progetto]] e [[ koalamanager/progetto ]]",
          "- [[vecchia-cartella/limiti-e-cautele#oggi]] spostato",
          "- [[non-esiste-da-nessuna-parte]] resta com'è",
          "- `[[codice/non/toccato.md]]`",
        ].join("\n"),
      );
      await sheet(root, "koalamanager/senza-titolo.md", "Testo senza titolo, vedi [[README]].\n");
      await sheet(root, "koalamanager/copia-a.md", "# Copia\n\nVedi [[README]].\n", old);
      await sheet(root, "koalamanager/copia-b.md", "# Copia\n\nVedi [[README]].\n");
      // The same words in another folder are another enclosure: never compared, never deleted.
      await sheet(root, "legale/copia-c.md", "# Copia\n\nVedi [[README]].\n");
      await sheet(
        root,
        "koalamanager/rimandi.md",
        "# Rimandi\n\nLa copia è [[koalamanager/copia-b|qui]] e [[koalamanager/copia-b#sopra]].\n",
        old,
      );
      // An agent wrote the diary: its receipts make the mistakes its own.
      await runAsSystem(
        "test: ricevute",
        () =>
          db.prisma
            .$executeRaw`INSERT INTO koala_memory_receipts (id,"spaceId",path,"botId","toolName")
          VALUES (${randomUUID()},${a.spaceId},'koalamanager/diario.md',${a.botId},'write')`,
      );
      const before = await tree(root);
      // With the keeper on and the cleaning off no copy goes, and no link is moved to one.
      const quiet = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "nightly",
        runDate: nextDate(),
      });
      expect(quiet!.fixed.map((fix) => fix.kind).sort()).toEqual([
        "link_form",
        "link_form",
        "link_moved",
        "title_added",
      ]);
      const untouched = await tree(root);
      expect(untouched["koalamanager/copia-b.md"]).toBe(before["koalamanager/copia-b.md"]);
      expect(untouched["koalamanager/rimandi.md"]).toBe(before["koalamanager/rimandi.md"]);
      expect((await rpc(a, "memberA").memoryKeeper.cleanings()).cleanings).toEqual([]);
      await expect(rpc(a, "memberA").memoryKeeper.setCleaning({ enabled: true })).rejects.toThrow(
        /Solo il proprietario e gli amministratori/,
      );
      await rpc(a, "owner").memoryKeeper.setCleaning({ enabled: true });
      // The index of the search has read the sheets, the copy too.
      const index = () =>
        koalaIndexSpaceMemory(
          {
            prisma: db.prisma,
            sheets: { spaceId: a.spaceId, list: () => koalaMemorySheetSources(root) },
          },
          a.spaceId,
        );
      const indexedCopies = () =>
        runAsSystem("test: le copie nell'indice della ricerca", () =>
          db.prisma.$queryRaw<Array<{ sourceKey: string }>>`
            SELECT DISTINCT "sourceKey" FROM koala_memory_pieces
            WHERE "spaceId" = ${a.spaceId} AND "sourceKey" LIKE 'sheet:%copia-%'
            ORDER BY "sourceKey"`.then((rows) => rows.map((row) => row.sourceKey)),
        );
      await index();
      expect(await indexedCopies()).toEqual([
        "sheet:koalamanager/copia-a.md",
        "sheet:koalamanager/copia-b.md",
        "sheet:legale/copia-c.md",
      ]);
      const result = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(result).toMatchObject({ status: "finished", exit: "goal" });
      // At once, before any pass of the index: the deleted copy is not in the search any more.
      expect(await indexedCopies()).toEqual([
        "sheet:koalamanager/copia-a.md",
        "sheet:legale/copia-c.md",
      ]);
      const after = await tree(root);
      // Only the identical copy of the same folder went; every other sheet is still there.
      expect(Object.keys(after).sort()).toEqual(
        Object.keys(before)
          .filter((path) => path !== "koalamanager/copia-b.md")
          .sort(),
      );
      expect(after["legale/copia-c.md"]).toBe(before["legale/copia-c.md"]);
      // The links that pointed to the copy now point to the sheet that stays.
      expect(after["koalamanager/rimandi.md"]).toBe(
        "# Rimandi\n\nLa copia è [[koalamanager/copia-a|qui]] e [[koalamanager/copia-a#sopra]].\n",
      );
      expect(after["koalamanager/diario.md"]).toContain("[[koalamanager/progetto|il progetto]]");
      expect(after["koalamanager/diario.md"]).toContain("e [[koalamanager/progetto]]");
      expect(after["koalamanager/diario.md"]).toContain(
        "[[legale/limiti-e-cautele#oggi]] spostato",
      );
      expect(after["koalamanager/diario.md"]).toContain("[[non-esiste-da-nessuna-parte]]");
      expect(after["koalamanager/diario.md"]).toContain("`[[codice/non/toccato.md]]`");
      expect(after["koalamanager/senza-titolo.md"]).toBe(
        "# Senza titolo\n\nTesto senza titolo, vedi [[README]].\n",
      );
      expect(after["koalamanager/copia-a.md"]).toBe(before["koalamanager/copia-a.md"]);
      expect(after["koalamanager/progetto.md"]).toBe(before["koalamanager/progetto.md"]);
      // The links and the title were fixed by the run before; this one only cleans.
      expect(result!.fixed.map((fix) => [fix.kind, fix.path]).sort()).toEqual([
        ["duplicate_deleted", "koalamanager/copia-b.md"],
        ["link_duplicate", "koalamanager/rimandi.md"],
        ["link_duplicate", "koalamanager/rimandi.md"],
      ]);
      // The deletion left its trace: what went, and the sheet that stays.
      const [cleaning] = (await rpc(a, "memberA").memoryKeeper.cleanings()).cleanings;
      expect(cleaning).toMatchObject({
        target: "sheet",
        path: "koalamanager/copia-b.md",
        original: "koalamanager/copia-a.md",
        removedCount: 1,
        document: null,
      });
      for (const person of ["guest", "consultant"] as const)
        expect(
          await rpc(a, person)
            .memoryKeeper.cleanings()
            .then(
              (value) => value.cleanings,
              () => [],
            ),
        ).toEqual([]);
      expect(result!.broken).toEqual([
        { path: "koalamanager/diario.md", target: "non-esiste-da-nessuna-parte" },
      ]);
      // The agent repeated a mistake: a rule is proposed, and nothing reaches the agent yet.
      const requests = (await rpc(a, "owner").memoryKeeper.requests()).requests;
      const rule = requests.find((request) => request.kind === "rule");
      expect(rule).toMatchObject({
        botId: a.botId,
        proposedRule: expect.stringContaining("[[cartella/foglio]]"),
      });
      expect(created).not.toHaveBeenCalled();
      const confirmed = await rpc(a, "memberA").memoryKeeper.resolve({
        id: rule!.id,
        answer: "confirmed",
      });
      expect(created).toHaveBeenCalledTimes(1);
      expect(created.mock.calls[0]![1]).toMatchObject({
        botId: a.botId,
        expectedRule: rule!.proposedRule,
      });
      expect(confirmed.checkId).toEqual(expect.any(String));
      // A second run finds nothing mechanical left.
      const again = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(again!.fixed).toEqual([]);
      expect(await tree(root)).toEqual(after);
      // «Riporta indietro»: the copy and its links return, and the keeper leaves them alone.
      expect(await rpc(a, "memberA").memoryKeeper.undoCleaning({ id: cleaning!.id })).toEqual({
        ok: true,
        mode: "restored",
        linksLeft: 0,
      });
      const back = await tree(root);
      expect(back["koalamanager/copia-b.md"]).toBe(before["koalamanager/copia-b.md"]);
      expect(back["koalamanager/rimandi.md"]).toBe(before["koalamanager/rimandi.md"]);
      expect((await rpc(a, "memberA").memoryKeeper.cleanings()).cleanings).toEqual([]);
      // The next pass of the index finds the copy that is back.
      await index();
      expect(await indexedCopies()).toContain("sheet:koalamanager/copia-b.md");
      await expect(
        rpc(a, "memberA").memoryKeeper.undoCleaning({ id: cleaning!.id }),
      ).rejects.toThrow(/già stata riportata indietro/);
      const kept = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(kept!.fixed).toEqual([]);
      expect(await tree(root)).toEqual(back);
    });

    it("asks about a contradiction with its two sources and does not touch either sheet", async () => {
      await sheet(
        root,
        "legale/contratto-officine.md",
        "# Contratto Officine Inventate\n\nLa durata del contratto è di 12 mesi.\n\nVedi [[amministrazione/fatture-officine]].\n",
      );
      await sheet(
        root,
        "amministrazione/fatture-officine.md",
        "# Fatture Officine Inventate\n\nIl contratto con Officine Inventate dura 24 mesi.\n",
      );
      reply = (focus) =>
        focus === "legale/contratto-officine.md"
          ? JSON.stringify({
              findings: [
                {
                  kind: "contradiction",
                  first: { path: focus, quote: "La durata del contratto è di 12 mesi." },
                  second: {
                    path: "amministrazione/fatture-officine.md",
                    quote: "Il contratto con Officine Inventate dura 24 mesi.",
                  },
                  question: "Il contratto dura 12 o 24 mesi?",
                },
                {
                  kind: "contradiction",
                  first: { path: focus, quote: "Una frase che nessun foglio contiene." },
                  second: { path: "amministrazione/fatture-officine.md", quote: "24 mesi" },
                  question: "Citazione inventata",
                },
              ],
            })
          : '{"findings":[]}';
      const before = await tree(root);
      const sent = emulator.requests.length;
      const result = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(result).toMatchObject({ status: "finished", exit: "goal" });
      expect(await tree(root)).toEqual(before);
      const contradictions = (await rpc(a, "memberB").memoryKeeper.requests()).requests.filter(
        (request) => request.kind === "contradiction",
      );
      expect(contradictions).toEqual([
        expect.objectContaining({
          question: "Il contratto dura 12 o 24 mesi?",
          first: expect.objectContaining({
            path: "legale/contratto-officine.md",
            quote: "La durata del contratto è di 12 mesi.",
            revision: expect.any(String),
          }),
          second: expect.objectContaining({
            path: "amministrazione/fatture-officine.md",
            quote: "Il contratto con Officine Inventate dura 24 mesi.",
          }),
        }),
      ]);
      // Every model call went through the Gateway first, under the keeper's purpose.
      const rows = await decisions(a);
      const mine = rows.filter((row) => row.purpose === KOALA_KEEPER_PURPOSE);
      expect(mine.filter((row) => row.outcome === "completed")).toHaveLength(
        emulator.requests.length,
      );
      expect(emulator.requests.length).toBeGreaterThan(sent);
      expect(rows.every((row) => row.purpose === KOALA_KEEPER_PURPOSE)).toBe(true);
      const last = (await rpc(a, "owner").memoryKeeper.status()).lastRun;
      expect(last).toMatchObject({
        modelCalls: emulator.requests.length - sent,
        model: `local/${MODEL}`,
      });
      expect(last!.gatewayDecisions).toBe(emulator.requests.length - sent);
      // A person answers: the request closes and the sheets still do not change.
      await rpc(a, "memberB").memoryKeeper.resolve({ id: contradictions[0]!.id, answer: "kept" });
      expect(await tree(root)).toEqual(before);
    });

    it("flags an orphan sheet for a person to link or archive", async () => {
      await sheet(root, "varie/appunto-isolato.md", "# Appunto isolato\n\nNessuno mi collega.\n");
      reply = () => '{"findings":[]}';
      await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "nightly",
        runDate: nextDate(),
      });
      const orphans = (await rpc(a, "owner").memoryKeeper.requests()).requests.filter(
        (request) => request.kind === "orphan",
      );
      expect(orphans.map((request) => request.first.path)).toContain("varie/appunto-isolato.md");
      expect(await readFile(join(root, "varie/appunto-isolato.md"), "utf8")).toBe(
        "# Appunto isolato\n\nNessuno mi collega.\n",
      );
      expect((await rpc(a, "owner").memoryKeeper.summary()).open).toBeGreaterThan(0);
    });

    it("keeps two companies apart and away from guests, consultants and other practices", async () => {
      const secret = `Panificio Segreto ${randomUUID()}`;
      await rpc(a, "memberA").practices.create({ clientName: secret, title: "Pratica riservata" });
      const before = await tree(root);
      const sent = emulator.requests.length;
      const other = await runKoalaMemoryKeeper(deps(), {
        spaceId: b.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(other).toMatchObject({ status: "finished", exit: "goal", looked: [] });
      expect(emulator.requests.length).toBe(sent);
      expect(await tree(root)).toEqual(before);
      expect((await rpc(b, "owner").memoryKeeper.requests()).requests).toEqual([]);
      expect((await rpc(b, "owner").memoryKeeper.status()).lastRun).toMatchObject({ looked: [] });
      for (const person of ["guest", "consultant", "otherGuest"] as const)
        expect(
          await rpc(a, person)
            .memoryKeeper.requests()
            .then(
              (value) => value.requests,
              () => [],
            ),
        ).toEqual([]);
      // The database itself: no row of the first company is visible to the second.
      const visible = await runAsTenant(
        { spaceId: b.spaceId, userId: b.people.owner },
        () =>
          db.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT (SELECT count(*) FROM koala_memory_keeper_requests WHERE "spaceId" = ${a.spaceId})::int
            + (SELECT count(*) FROM koala_memory_keeper_runs WHERE "spaceId" = ${a.spaceId})::int
            + (SELECT count(*) FROM koala_memory_keeper_settings WHERE "spaceId" = ${a.spaceId})::int AS n`,
      );
      expect(visible[0]!.n).toBe(0);
      // A company person who is not an administrator does not read the register.
      const register = await runAsTenant(
        { spaceId: a.spaceId, userId: a.people.memberA },
        () =>
          db.prisma.$queryRaw<Array<{ n: number }>>`
          SELECT count(*)::int AS n FROM koala_memory_keeper_runs WHERE "spaceId" = ${a.spaceId}`,
      );
      expect(register[0]!.n).toBe(0);
      // No prompt ever carried a practice of a client.
      expect(JSON.stringify(emulator.requests)).not.toContain(secret);
      // Requests are never deleted, not even by a person of the company.
      const removed = await runAsTenant(
        { spaceId: a.spaceId, userId: a.people.owner },
        () =>
          db.prisma
            .$executeRaw`DELETE FROM koala_memory_keeper_requests WHERE "spaceId" = ${a.spaceId}`,
      );
      expect(removed).toBe(0);
    });

    it("stops at the budget, after two rounds without improvement, or at the goal", async () => {
      const when = new Date();
      for (const name of ["uno", "due", "tre"])
        await sheet(root, `budget/${name}.md`, `# Foglio ${name}\n\nVedi [[README]].\n`, when);
      reply = () => '{"findings":[]}';
      const sent = emulator.requests.length;
      const budget = await runKoalaMemoryKeeper(deps({ nightlyCalls: 1, perRound: 1 }), {
        spaceId: a.spaceId,
        kind: "nightly",
        runDate: nextDate(),
      });
      expect(budget).toMatchObject({ exit: "budget", modelCalls: 1, rounds: 1 });
      expect(emulator.requests.length).toBe(sent + 1);

      // The Gateway refuses the model: nothing is sent, and the loop stops on its own.
      process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST = "anthropic";
      try {
        for (const name of ["uno", "due", "tre"])
          await sheet(root, `budget/${name}.md`, `# Foglio ${name}\n\nVedi ancora [[README]].\n`);
        const denied = await runKoalaMemoryKeeper(deps({ perRound: 1 }), {
          spaceId: a.spaceId,
          kind: "nightly",
          runDate: nextDate(),
        });
        expect(denied).toMatchObject({ exit: "no_progress", rounds: 2 });
        expect(emulator.requests.length).toBe(sent + 1);
        const refused = (await decisions(a)).filter((row) => row.outcome === "denied");
        expect(refused.length).toBe(denied!.modelCalls);
        expect(refused.every((row) => row.purpose === KOALA_KEEPER_PURPOSE)).toBe(true);
      } finally {
        delete process.env.RAKAZO_MODEL_PROVIDER_ALLOWLIST;
      }

      for (const name of ["uno", "due", "tre"])
        await sheet(root, `budget/${name}.md`, `# Foglio ${name}\n\nVedi sempre [[README]].\n`);
      const goal = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "nightly",
        runDate: nextDate(),
      });
      expect(goal).toMatchObject({ exit: "goal" });
      expect(emulator.requests.length).toBeGreaterThan(sent + 1);
      // The same day's run is never run twice.
      expect(
        await runKoalaMemoryKeeper(deps(), {
          spaceId: a.spaceId,
          kind: "nightly",
          runDate: `2026-12-${String(day).padStart(2, "0")}`,
        }),
      ).toBeNull();
    });

    it("stops when the person who turned it on is no longer an administrator", async () => {
      await rpc(a, "owner").memoryKeeper.setEnabled({ enabled: false });
      // Turned on by the owner, then the owner's row is handed to a person without the role.
      await runAsSystem(
        "test: custode acceso da un membro",
        () =>
          db.prisma.$executeRaw`UPDATE koala_memory_keeper_settings
          SET enabled = true, "actorUserId" = ${a.people.memberA} WHERE "spaceId" = ${a.spaceId}`,
      );
      const before = await tree(root);
      const stopped = await runKoalaMemoryKeeper(deps(), {
        spaceId: a.spaceId,
        kind: "weekly",
        runDate: nextDate(),
      });
      expect(stopped).toMatchObject({ status: "stopped" });
      expect(await tree(root)).toEqual(before);
    });
  },
);
