import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { KoalaMemoryFingerprints, KoalaMemorySearchDeps } from "@rakazo/adapters";
import {
  koalaForgetMemorySearchCache,
  koalaIndexSpaceMemory,
  koalaMemoryToolHandlers,
  koalaOpenMemorySource,
  koalaSearchMemory,
} from "@rakazo/adapters";
import { koalaFakeFingerprint, koalaSourceText } from "@rakazo/core";
import { INVENTED_MIME, inventedPdf } from "@rakazo/core/koala-sources-fixtures";
import {
  addKoalaSourceVersion,
  createDb,
  createKoalaChatsService,
  createKoalaPractice,
  createThreadMessage,
  getKoalaPractice,
  koalaMemoryIndexCounts,
  koalaVisibleMemoryPieceIds,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import { seedKoalaPracticeCompany } from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { koalaMemorySheetSources } from "./koala-memory-sheets-source.js";

/**
 * Koala fork, memoria: ricerca unica. Permissions do not widen: for every deposit, a person
 * finds a source only if they can read it today, and a source they cannot read answers exactly
 * as one that does not exist. Every piece of text here is invented.
 */
const fake: KoalaMemoryFingerprints = {
  name: "local/intfloat/multilingual-e5-base",
  ofQuestion: async (_actor, question) => koalaFakeFingerprint(question),
  ofPassages: async (_actor, texts) => texts.map((text) => koalaFakeFingerprint(text)),
};
const text = (value: string) => [{ kind: "text" as const, text: value }];

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Koala memory: one search, same permissions",
  () => {
    let db: ReturnType<typeof createDb>;
    let company: KoalaPracticeCompany;
    let other: KoalaPracticeCompany;
    let sheets: string;
    let hiddenBotId: string;
    let practiceId: string;
    const threads = {} as Record<"privateA" | "sharedAB" | "otherCompany", string>;
    const messages = {} as Record<"copper" | "copperReply" | "leasing" | "otherCompany", string>;
    const documents = {} as Record<"agent" | "chatScoped", string>;

    const deps = (
      options: { fingerprints?: boolean; sheets?: boolean } = {},
    ): KoalaMemorySearchDeps => ({
      prisma: db.prisma,
      fingerprints: options.fingerprints === false ? null : fake,
      sheets: options.sheets === false ? null : { spaceId: company.spaceId },
    });
    const actor = (person: KoalaPracticePerson, from = company) => ({
      spaceId: from.spaceId,
      userId: from.people[person],
    });
    const index = (from = company) =>
      koalaIndexSpaceMemory(
        {
          prisma: db.prisma,
          fingerprints: fake,
          sheets: { spaceId: company.spaceId, list: () => koalaMemorySheetSources(sheets) },
        },
        from.spaceId,
        { settleMs: 0, now: new Date(Date.now() + 60_000) },
      );
    const find = async (person: KoalaPracticePerson, query: string, from = company) =>
      (await koalaSearchMemory(deps(), actor(person, from), { query, limit: 20 })).sources;
    const keysOf = async (person: KoalaPracticePerson, query: string, from = company) =>
      (await find(person, query, from)).map((source) => source.key);

    beforeAll(async () => {
      db = createDb(process.env.DATABASE_URL!, { encryptContent: true });
      const label = `ricerca-${randomUUID().slice(0, 8)}`;
      company = await seedKoalaPracticeCompany(db.prisma, label);
      other = await seedKoalaPracticeCompany(db.prisma, `${label}-altra`);
      const chats = createKoalaChatsService(db.prisma);
      const say = async (
        threadId: string,
        who: { person: KoalaPracticePerson; from?: KoalaPracticeCompany } | "agente",
        words: string,
        from = company,
      ) =>
        (
          await runAsSystem("test fixture: invented message", () =>
            createThreadMessage(db.prisma, {
              threadId,
              role: who === "agente" ? "bot" : "user",
              ...(who === "agente"
                ? { botId: from.botId }
                : { authorUserId: (who.from ?? from).people[who.person] }),
              blocks: text(words),
            }),
          )
        ).id;

      threads.privateA = (
        await chats.create(actor("memberA"), { botId: company.botId, clientNonce: randomUUID() })
      ).threadId;
      messages.copper = await say(
        threads.privateA,
        { person: "memberA" },
        "Il fornitore del rame elettrolitico è Rameria Alfa, a 9,90 euro al chilo.",
      );
      messages.copperReply = await say(
        threads.privateA,
        "agente",
        "Segnato: Rameria Alfa consegna il rame in dodici giorni.",
      );
      threads.sharedAB = (
        await chats.create(actor("memberA"), { botId: company.botId, clientNonce: randomUUID() })
      ).threadId;
      messages.leasing = await say(
        threads.sharedAB,
        { person: "memberA" },
        "La scadenza del leasing del furgone è il 12 marzo.",
      );
      threads.otherCompany = (
        await chats.create(actor("memberA", other), {
          botId: other.botId,
          clientNonce: randomUUID(),
        })
      ).threadId;
      messages.otherCompany = await say(
        threads.otherCompany,
        { person: "memberA", from: other },
        "Il fornitore del rame dell'altra azienda è Rameria Beta.",
        other,
      );

      await runAsSystem("test fixture: shares, notes, a hidden agent", async () => {
        await db.prisma
          .$executeRaw`INSERT INTO koala_chats_shares (id,"spaceId","threadId",recipient,"userId")
        VALUES (${randomUUID()},${company.spaceId},${threads.sharedAB},'user',${company.people.memberB})`;
        const agentNotes = await db.prisma.memoryDocument.findFirst({
          where: { spaceId: company.spaceId, botId: company.botId, path: "MEMORY.md" },
          select: { id: true },
        });
        documents.agent = agentNotes
          ? (
              await db.prisma.memoryDocument.update({
                where: { id: agentNotes.id },
                data: {
                  content: "- Il codice del cancello carraio è 4471.",
                  revision: { increment: 1 },
                },
                select: { id: true },
              })
            ).id
          : (
              await db.prisma.memoryDocument.create({
                data: {
                  spaceId: company.spaceId,
                  userId: company.people.owner,
                  botId: company.botId,
                  scope: "bot",
                  path: "MEMORY.md",
                  content: "- Il codice del cancello carraio è 4471.",
                },
                select: { id: true },
              })
            ).id;
        // The memory of one private chat: only who reads that chat reads it.
        documents.chatScoped = (
          await db.prisma.memoryDocument.create({
            data: {
              spaceId: company.spaceId,
              userId: company.people.memberA,
              botId: company.botId,
              scope: "bot",
              path: `koala-use/${Buffer.from(threads.privateA).toString("base64url")}/MEMORY.md`,
              content: "- Rameria Alfa vuole il pagamento anticipato del rame.",
            },
            select: { id: true },
          })
        ).id;
        await db.prisma
          .$executeRaw`INSERT INTO koala_use_origins (kind,"itemId","spaceId","botId","sourceThreadId","chatScoped")
        VALUES ('memory',${documents.chatScoped},${company.spaceId},${company.botId},${threads.privateA},true)`;
        hiddenBotId = (
          await db.prisma.bot.create({
            data: {
              spaceId: company.spaceId,
              userId: company.people.owner,
              name: "Riservato",
              color: "ink",
            },
            select: { id: true },
          })
        ).id;
        // The folder «segreto» is the memory of an agent only the owner can use.
        await db.prisma
          .$executeRaw`INSERT INTO koala_access_memory_folders ("spaceId",folder,"agentKey","botId")
        VALUES (${company.spaceId},'segreto',${hiddenBotId},${hiddenBotId})`;
      });

      const scope = actor("memberA");
      await runAsTenant(scope, async () => {
        practiceId = (
          await createKoalaPractice(db.prisma, scope, {
            clientName: "Immobiliare",
            title: "Affitto capannone",
          })
        ).id;
        const bytes = inventedPdf([["Art. 9 - Il canone del capannone è 3.300 euro al mese."]]);
        await addKoalaSourceVersion(db.prisma, scope, {
          practiceId,
          title: "Contratto di affitto",
          file: { name: "c.pdf", mimeType: INVENTED_MIME.pdf, bytes, storageKey: randomUUID() },
          channel: "upload",
          origin: "person",
          broughtByName: "Persona inventata",
          extraction: "done",
          passages: koalaSourceText(bytes, INVENTED_MIME.pdf, "c.pdf").passages,
        });
      });

      sheets = await mkdtemp(join(tmpdir(), "koala-ricerca-fogli-"));
      for (const [path, body] of [
        [
          "comune/orari.md",
          "# Orari\n\nQuando apre l'ufficio.\n\nL'ufficio apre alle 8 e chiude alle 17.",
        ],
        [
          "segreto/piano.md",
          "# Piano riservato\n\nIl piano di apertura.\n\nApriamo una sede a Lione nel 2028.",
        ],
      ] as const) {
        await mkdir(dirname(join(sheets, path)), { recursive: true });
        await writeFile(join(sheets, path), `${body}\n`);
      }
      await index();
      await index(other);
    });

    afterAll(async () => {
      if (sheets) await rm(sheets, { recursive: true, force: true });
      await db?.pool.end();
    });

    it("indexes every deposit once: a second pass writes nothing and leaves no doubles", async () => {
      const before = await koalaMemoryIndexCounts(db.prisma, company.spaceId);
      expect(Object.fromEntries(before.map((row) => [row.deposit, row.places]))).toMatchObject({
        chat: 3,
        foglio: 2,
        pratica: 1,
      });
      expect(before.find((row) => row.deposit === "appunti")!.places).toBeGreaterThanOrEqual(2);
      for (const row of before) expect(row.fingerprints).toBe(row.pieces);
      const again = await index();
      for (const deposit of Object.values(again.deposits))
        expect(deposit).toEqual({ written: 0, removed: 0 });
      expect(again.fingerprints.computed).toBe(0);
      expect(await koalaMemoryIndexCounts(db.prisma, company.spaceId)).toEqual(before);
    });

    it("previews the counts without writing anything", async () => {
      const preview = await koalaIndexSpaceMemory(
        { prisma: db.prisma, fingerprints: fake, sheets: null },
        company.spaceId,
        { apply: false },
      );
      expect(preview.applied).toBe(false);
      expect(preview.fingerprints.computed).toBe(0);
    });

    it("stores the text and the fingerprint sealed, as the content of the space", async () => {
      const rows = await runAsSystem(
        "test: raw index rows",
        () =>
          db.prisma.$queryRaw<Array<{ content: string; fingerprint: string | null }>>`
        SELECT content, fingerprint FROM koala_memory_pieces WHERE "spaceId" = ${company.spaceId}`,
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.content).toMatch(/^rkz1:/);
        expect(row.fingerprint).toMatch(/^rkz1:/);
        expect(row.content).not.toContain("Rameria");
      }
    });

    it("chat: a private chat is found by its owner and by nobody else", async () => {
      const key = `message:${messages.copper}`;
      expect(await keysOf("memberA", "chi è il fornitore del rame")).toContain(key);
      for (const person of ["memberB", "owner", "guest", "consultant"] as const)
        expect(await keysOf(person, "chi è il fornitore del rame")).not.toContain(key);
      const found = (await find("memberA", "chi è il fornitore del rame")).find(
        (source) => source.key === key,
      )!;
      expect(found).toMatchObject({
        deposit: "chat",
        who: expect.stringContaining("memberA"),
        link: { kind: "message", threadId: threads.privateA, messageId: messages.copper },
      });
      expect(found.snippet).toContain("Rameria Alfa");
      expect(found.when).toBeTruthy();
    });

    it("chat: a shared chat is found by the people it is shared with", async () => {
      const key = `message:${messages.leasing}`;
      expect(await keysOf("memberA", "scadenza leasing furgone")).toContain(key);
      expect(await keysOf("memberB", "scadenza leasing furgone")).toContain(key);
      expect(await keysOf("guest", "scadenza leasing furgone")).not.toContain(key);
    });

    it("a source you cannot see answers exactly like one that does not exist", async () => {
      const hidden = await koalaOpenMemorySource(
        deps(),
        actor("memberB"),
        `message:${messages.copper}`,
      );
      const missing = await koalaOpenMemorySource(
        deps(),
        actor("memberB"),
        `message:${randomUUID()}`,
      );
      expect(hidden).toBeNull();
      expect(missing).toBeNull();
      expect(JSON.stringify(hidden)).toBe(JSON.stringify(missing));
      // The same question with and without the hidden source in the space: the same list.
      const question = "rame elettrolitico Rameria Alfa";
      const seen = await keysOf("memberB", question);
      expect(seen.some((key) => key.includes(messages.copper))).toBe(false);
      expect(seen.some((key) => key.includes(messages.copperReply))).toBe(false);
      const opened = await koalaOpenMemorySource(
        deps(),
        actor("memberA"),
        `message:${messages.copper}`,
      );
      expect(opened?.text).toContain("Rameria Alfa");
      expect(opened?.after?.map((message) => message.source.key)).toEqual([
        `message:${messages.copperReply}`,
      ]);
      expect(opened?.after?.[0]).toMatchObject({
        whole: true,
        text: expect.stringContaining("dodici giorni"),
      });
    });

    it("notes: an agent's notes follow the agent, a chat's memory follows the chat", async () => {
      const gate = await keysOf("memberB", "codice del cancello carraio");
      expect(gate.some((key) => key.startsWith(`note:${documents.agent}:`))).toBe(true);
      const scoped = (key: string) => key.startsWith(`note:${documents.chatScoped}:`);
      expect((await keysOf("memberA", "pagamento anticipato del rame")).some(scoped)).toBe(true);
      for (const person of ["memberB", "owner", "guest"] as const)
        expect((await keysOf(person, "pagamento anticipato del rame")).some(scoped)).toBe(false);
    });

    it("practices: practice memory is found exactly by who can open the practice", async () => {
      // A place of a practice says whose practice it is: the client, then the practice.
      const mine = (await find("owner", "capannone")).filter(
        (source) => source.deposit === "pratica",
      );
      expect(mine.length).toBeGreaterThan(0);
      for (const source of mine) expect(source.title).toMatch(/^Immobiliare · Affitto capannone/);
      let readers = 0;
      for (const person of [
        "owner",
        "memberA",
        "memberB",
        "guest",
        "otherGuest",
        "consultant",
      ] as const) {
        const scope = actor(person);
        const readable = Boolean(
          await runAsTenant(scope, () => getKoalaPractice(db.prisma, scope, practiceId)).catch(
            () => null,
          ),
        );
        const found = (await find(person, "canone del capannone")).some(
          (source) => source.deposit === "pratica" && source.snippet.includes("3.300"),
        );
        expect(found, person).toBe(readable);
        if (readable) readers++;
      }
      expect(readers).toBeGreaterThan(0);
      expect(readers).toBeLessThan(6);
    });

    it("sheets: the folder rule decides, guests read no sheet, another space has none", async () => {
      const sheet = (path: string) => `sheet:${path}`;
      expect(await keysOf("owner", "sede a Lione")).toContain(sheet("segreto/piano.md"));
      expect(await keysOf("memberA", "sede a Lione")).not.toContain(sheet("segreto/piano.md"));
      expect(await keysOf("memberA", "quando apre l'ufficio")).toContain(sheet("comune/orari.md"));
      expect(await keysOf("guest", "quando apre l'ufficio")).not.toContain(
        sheet("comune/orari.md"),
      );
      // Without the sheets configured for this space, no sheet is returned to anybody.
      const without = await koalaSearchMemory(deps({ sheets: false }), actor("owner"), {
        query: "sede a Lione",
      });
      expect(without.sources.some((source) => source.deposit === "foglio")).toBe(false);
      // The sheets belong to one space: named for another one, nobody finds a sheet here.
      const elsewhere = await koalaSearchMemory(
        { ...deps(), sheets: { spaceId: other.spaceId } },
        actor("owner"),
        { query: "sede a Lione" },
      );
      expect(elsewhere.sources.some((source) => source.deposit === "foglio")).toBe(false);
    });

    it("puts the newest first on request without changing which places are found", async () => {
      const query = { query: "Rameria Alfa rame", limit: 5 };
      const byRelevance = await koalaSearchMemory(deps(), actor("memberA"), query);
      const newestFirst = await koalaSearchMemory(deps(), actor("memberA"), {
        ...query,
        order: "recenti",
      });
      const keys = (result: typeof byRelevance) => result.sources.map((source) => source.key);
      expect([...keys(newestFirst)].sort()).toEqual([...keys(byRelevance)].sort());
      const moments = newestFirst.sources.map((source) => source.when ?? "");
      expect(moments).toEqual([...moments].sort().reverse());
    });

    it("never crosses a space", async () => {
      const mine = await find("memberA", "fornitore del rame");
      expect(mine.map((source) => source.key)).not.toContain(`message:${messages.otherCompany}`);
      const theirs = await find("memberA", "fornitore del rame", other);
      expect(theirs.map((source) => source.key)).toContain(`message:${messages.otherCompany}`);
      for (const id of [messages.copper, messages.copperReply, messages.leasing])
        expect(theirs.map((source) => source.key)).not.toContain(`message:${id}`);
      // A person of another company, asking in this company's space, is nobody here.
      const stranger = await koalaSearchMemory(
        deps(),
        { spaceId: company.spaceId, userId: other.people.memberA },
        { query: "fornitore del rame" },
      );
      expect(stranger.sources).toEqual([]);
    });

    it("is decided by the database: a person's own context sees no piece of a hidden source", async () => {
      const piecesOf = async (person: KoalaPracticePerson) => {
        const scope = actor(person);
        return runAsTenant(scope, () => koalaVisibleMemoryPieceIds(db.prisma, company.spaceId));
      };
      const [rows] = [
        await runAsSystem(
          "test: the pieces of the private chat",
          () =>
            db.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM koala_memory_pieces WHERE "threadId" = ${threads.privateA}`,
        ),
      ];
      expect(rows.length).toBe(2);
      const [a, b] = [await piecesOf("memberA"), await piecesOf("memberB")];
      for (const row of rows) {
        expect(a.has(row.id)).toBe(true);
        expect(b.has(row.id)).toBe(false);
      }
      // A person never writes the index.
      const scope = actor("memberA");
      const changed = await runAsTenant(
        scope,
        () =>
          db.prisma.$executeRaw`UPDATE koala_memory_pieces SET model = NULL, fingerprint = NULL
        WHERE "spaceId" = ${company.spaceId}`,
      ).catch(() => 0);
      expect(changed).toBe(0);
    });

    it("falls back to words, and says so, when the fingerprint service does not answer", async () => {
      const broken: KoalaMemoryFingerprints = {
        ...fake,
        ofQuestion: async () => {
          throw new Error("spento");
        },
      };
      const result = await koalaSearchMemory(
        { ...deps(), fingerprints: broken },
        actor("memberA"),
        {
          query: "scadenza del leasing del furgone",
        },
      );
      expect(result.mode).toBe("parole");
      expect(result.sources[0]?.key).toBe(`message:${messages.leasing}`);
      const off = await koalaSearchMemory(deps({ fingerprints: false }), actor("memberA"), {
        query: "scadenza del leasing del furgone",
      });
      expect(off.mode).toBe("parole");
      expect((await koalaSearchMemory(deps(), actor("memberA"), { query: "leasing" })).mode).toBe(
        "significato",
      );
    });

    it("agents: the two tools use the permissions of the person the turn is for", async () => {
      const turn = (
        person: KoalaPracticePerson | null,
        options: { outside?: boolean; added?: boolean } = {},
      ) => {
        const finished: unknown[] = [];
        const ctx = {
          deps: { prisma: db.prisma },
          run: {
            id: randomUUID(),
            spaceId: company.spaceId,
            userId: company.people[person ?? "owner"],
            botId: company.botId,
            threadId: threads.sharedAB,
          },
          source: { myChatsAllowed: person !== null, koalaAddedAgent: options.added ?? false },
          trust: { receivedOutsideMessage: async () => options.outside ?? false },
          secrets: [],
        };
        const use = async (name: string, args: Record<string, unknown>) => {
          await koalaMemoryToolHandlers[name]!(
            ctx as never,
            { name, args, finish: (result: unknown) => finished.push(result) } as never,
          );
          return finished.at(-1) as {
            error?: string;
            errore?: string;
            trovati?: Array<{ fonte: string }>;
            testo?: string;
          };
        };
        return use;
      };
      const question = { domanda: "fornitore del rame elettrolitico" };
      const key = `message:${messages.copper}`;
      const a = await turn("memberA")("cerca_memoria", question);
      expect(a.trovati?.map((hit) => hit.fonte)).toContain(key);
      const b = await turn("memberB")("cerca_memoria", question);
      expect(b.trovati?.map((hit) => hit.fonte)).not.toContain(key);
      expect((await turn("memberA")("apri_fonte", { fonte: key })).testo).toContain("Rameria Alfa");
      // Hidden and missing are the same answer for the agent too.
      const hidden = await turn("memberB")("apri_fonte", { fonte: key });
      const missing = await turn("memberB")("apri_fonte", { fonte: `message:${randomUUID()}` });
      expect(hidden.errore).toBeTruthy();
      expect(hidden).toEqual(missing);
      // A turn nobody asked for directly, one that read outside text, an agent added for one
      // request: no person's permissions to use, so nothing is searched.
      for (const use of [
        turn(null),
        turn("memberA", { outside: true }),
        turn("memberA", { added: true }),
      ]) {
        const refused = await use("cerca_memoria", question);
        expect(refused.error).toMatch(/solo quando una persona/);
        expect(refused.trovati).toBeUndefined();
        expect((await use("apri_fonte", { fonte: key })).error).toMatch(/solo quando una persona/);
      }
    });

    it("reads every message of a chat, in the order it was written, whatever its date says", async () => {
      // A message that arrives with an older date than the ones already read (an import, a
      // clock that was wrong) must not be skipped: the sweep follows the chat's own order.
      const late = await runAsSystem("test: a message with a date in the past", async () => {
        const created = await createThreadMessage(db.prisma, {
          threadId: threads.sharedAB,
          role: "bot",
          botId: company.botId,
          blocks: text("Il furgone nuovo arriva con la targa provvisoria."),
        });
        await db.prisma
          .$executeRaw`UPDATE messages SET "createdAt" = ${new Date("2025-01-10T09:00:00.000Z")} WHERE id = ${created.id}`;
        return created.id;
      });
      const pass = await index();
      expect(pass.deposits.chat.written).toBe(1);
      koalaForgetMemorySearchCache(db.prisma);
      expect(await keysOf("memberB", "targa provvisoria del furgone")).toContain(`message:${late}`);
      // And nothing is read twice.
      expect((await index()).deposits.chat.written).toBe(0);
    });

    it("drops a message from the index the moment its words change, then reads it again", async () => {
      const before = `message:${messages.copperReply}`;
      expect(await keysOf("memberA", "consegna in dodici giorni")).toContain(before);
      await runAsSystem("test: a message is corrected", () =>
        db.prisma.message.update({
          where: { id: messages.copperReply },
          data: { blocks: text("Segnato: Rameria Alfa consegna il rame in venti giorni.") },
        }),
      );
      // At once, before any sweep: the old words are not in the index any more.
      const left = await runAsSystem(
        "test: pieces of the corrected message",
        () =>
          db.prisma.$queryRaw<Array<{ count: number }>>`
          SELECT count(*)::int AS count FROM koala_memory_pieces
          WHERE "messageId" = ${messages.copperReply}`,
      );
      expect(left[0]!.count).toBe(0);
      koalaForgetMemorySearchCache(db.prisma);
      expect(await keysOf("memberA", "consegna in dodici giorni")).not.toContain(before);
      // The next sweep reads the chat again from that message, and only that one is new.
      expect((await index()).deposits.chat.written).toBe(1);
      koalaForgetMemorySearchCache(db.prisma);
      const found = (await find("memberA", "consegna in venti giorni")).find(
        (source) => source.key === before,
      );
      expect(found?.snippet).toContain("venti giorni");
      expect(found?.who).toBe("Assistant");
    });

    it("forgets a piece when its source goes", async () => {
      await runAsSystem("test: delete a message, a note line and a sheet", async () => {
        await db.prisma.message.delete({ where: { id: messages.leasing } });
        await db.prisma.memoryDocument.update({
          where: { id: documents.agent },
          data: { content: "- Il magazzino chiude alle 18.", revision: { increment: 1 } },
        });
      });
      await rm(join(sheets, "comune/orari.md"));
      const pass = await index();
      expect(pass.deposits.foglio.removed).toBe(1);
      koalaForgetMemorySearchCache(db.prisma);
      expect(await keysOf("memberA", "scadenza leasing furgone")).not.toContain(
        `message:${messages.leasing}`,
      );
      expect(await keysOf("memberA", "quando apre l'ufficio")).not.toContain(
        "sheet:comune/orari.md",
      );
      expect(
        (await find("memberA", "codice del cancello carraio")).some((s) =>
          s.snippet.includes("4471"),
        ),
      ).toBe(false);
      expect(
        (await find("memberA", "quando chiude il magazzino")).some((s) => s.snippet.includes("18")),
      ).toBe(true);
      const left = await runAsSystem(
        "test: pieces left of the deleted sources",
        () =>
          db.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM koala_memory_pieces
        WHERE "messageId" = ${messages.leasing} OR path = 'comune/orari.md'`,
      );
      expect(left[0]!.count).toBe(0);
    });
  },
);
