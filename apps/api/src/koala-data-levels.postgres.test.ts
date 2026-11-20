import { randomUUID } from "node:crypto";
import type { ArtifactStore } from "@rakazo/adapter-kit";
import { KoalaLevelDeniedError, koalaGateway, koalaLevelDenialChatText } from "@rakazo/adapters";
import type { KoalaDataLevel } from "@rakazo/contracts";
import {
  addKoalaSourceVersion,
  createDb,
  createKoalaPractice,
  KoalaDataLevelError,
  koalaChangeDocumentLevel,
  koalaDocumentLevel,
  koalaLevelRules,
  koalaRaiseRunLevel,
  koalaRunDataLevel,
  koalaUpdateLevelRule,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { seedKoalaCompanyAdmin } from "@rakazo/db/koala-access-fixtures-test-support";
import type {
  KoalaPracticeCompany,
  KoalaPracticePerson,
} from "@rakazo/db/koala-practices-test-support";
import {
  koalaPracticeActor,
  seedKoalaPracticeCompany,
} from "@rakazo/db/koala-practices-test-support";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createOwnedArtifact } from "./content/artifacts.js";

/**
 * Koala fork, livelli di riservatezza (20/11/2026), on PostgreSQL with the restricted login:
 * the default level, the choice at upload, who may change it, the level of a call (the highest
 * of what it sends), the gateway's log, a fake rule that blocks Riservato towards a provider it
 * does not admit, and the rule table kept per space. Invented people, files and text only.
 */
const LOCAL = "http://127.0.0.1:9/v1";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")("Koala data levels on PostgreSQL", () => {
  let db: ReturnType<typeof createDb>;
  let company: KoalaPracticeCompany;
  let other: KoalaPracticeCompany;
  const stored = new Set<string>();
  const artifacts = {
    async put() {
      const id = `blob-${randomUUID()}`;
      stored.add(id);
      return { id };
    },
    async remove(id: string) {
      stored.delete(id);
    },
  } as unknown as ArtifactStore;
  const saved = {
    models: process.env.RAKAZO_LOCAL_MODELS,
    url: process.env.RAKAZO_LOCAL_MODELS_URL,
    providers: process.env.KOALA_MODEL_PROVIDERS,
    ids: process.env.KOALA_MODEL_IDS,
  };

  const actor = (person: KoalaPracticePerson, of: KoalaPracticeCompany = company) =>
    koalaPracticeActor(of, person);
  const as = <T>(
    person: KoalaPracticePerson,
    work: (scope: { spaceId: string; userId: string }) => Promise<T>,
    of: KoalaPracticeCompany = company,
  ) => {
    const scope = { spaceId: of.spaceId, userId: of.people[person] };
    return runAsTenant(scope, () => work(scope));
  };
  const upload = (person: KoalaPracticePerson, level?: KoalaDataLevel, name = "nota.txt") =>
    runAsTenant(actor(person), () =>
      createOwnedArtifact({ prisma: db.prisma, artifacts }, actor(person), {
        botId: company.botId,
        threadId: company.threadId,
        name,
        mimeType: "text/plain",
        contentBase64: Buffer.from(`Testo inventato ${randomUUID()}`).toString("base64"),
        clientNonce: randomUUID(),
        level,
      }),
    );
  const newRun = async (threadId: string, delegatedFromRunId?: string) => {
    const runId = randomUUID();
    const taskId = randomUUID();
    await runAsSystem("test fixture: a run of the chat", async () => {
      await db.prisma
        .$executeRaw`INSERT INTO tasks (id,"spaceId","userId","botId","threadId",prompt,status,"updatedAt")
        VALUES (${taskId},${company.spaceId},${company.people.owner},${company.botId},${threadId},'Compito inventato','running',now())`;
      await db.prisma
        .$executeRaw`INSERT INTO runs (id,"spaceId","botId","threadId","taskId","userId",status,trigger,"delegatedFromRunId","updatedAt")
        VALUES (${runId},${company.spaceId},${company.botId},${threadId},${taskId},${company.people.owner},'running','user',${delegatedFromRunId ?? null},now())`;
    });
    return runId;
  };
  const newThread = async () => {
    const threadId = randomUUID();
    await runAsSystem(
      "test fixture: another chat",
      () =>
        db.prisma.$executeRaw`INSERT INTO threads (id,"spaceId","userId","botId","isPrimary")
        VALUES (${threadId},${company.spaceId},${company.people.owner},${company.botId},false)`,
    );
    return threadId;
  };
  const decision = (purpose: string) =>
    runAsSystem("test read: the gateway's log", async () => {
      const [row] = await db.prisma.$queryRaw<
        Array<{
          dataClass: string;
          outcome: string;
          reason: string | null;
          usedModel: string | null;
        }>
      >`SELECT "dataClass", outcome, reason, "usedModel" FROM koala_model_decisions
        WHERE purpose = ${purpose} ORDER BY "createdAt" DESC LIMIT 1`;
      return row;
    });

  beforeAll(async () => {
    process.env.RAKAZO_LOCAL_MODELS = "koala-finto";
    process.env.RAKAZO_LOCAL_MODELS_URL = LOCAL;
    process.env.KOALA_MODEL_PROVIDERS = "anthropic:oauth";
    process.env.KOALA_MODEL_IDS = "";
    db = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    company = await seedKoalaPracticeCompany(db.prisma, "livelli");
    other = await seedKoalaPracticeCompany(db.prisma, "livelli-altra");
    // memberB is a company administrator; memberA a plain company person.
    await seedKoalaCompanyAdmin(db.prisma, {
      spaceId: company.spaceId,
      userId: company.people.memberB,
    });
  });
  afterAll(async () => {
    for (const [key, value] of [
      ["RAKAZO_LOCAL_MODELS", saved.models],
      ["RAKAZO_LOCAL_MODELS_URL", saved.url],
      ["KOALA_MODEL_PROVIDERS", saved.providers],
      ["KOALA_MODEL_IDS", saved.ids],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await db?.pool.end();
  });

  it("a file nobody labelled is Privato; a file from email or an agent too", async () => {
    const plain = await upload("owner");
    const level = await as("owner", (scope) => koalaDocumentLevel(db.prisma, scope, plain.id));
    expect(level).toMatchObject({ level: "privato", chosen: false, events: [] });
    // A file an agent made (email, WhatsApp and web arrive the same way: no person uploads).
    const agentFile = randomUUID();
    const runId = await newRun(company.threadId);
    await runAsSystem(
      "test fixture: a file an agent made",
      () =>
        db.prisma
          .$executeRaw`INSERT INTO artifacts (id,"spaceId","userId","botId","runId",name,"mimeType",size,hash,"storageKey")
        VALUES (${agentFile},${company.spaceId},${company.people.owner},${company.botId},${runId},'allegato.pdf','application/pdf',1,'h','k')`,
    );
    const fromAgent = await as("owner", (scope) => koalaDocumentLevel(db.prisma, scope, agentFile));
    expect(fromAgent).toMatchObject({ level: "privato", chosen: false, canChange: true });
    // Nobody uploaded it: only the owner and administrators may label it.
    const memberView = await as("memberA", (scope) =>
      koalaDocumentLevel(db.prisma, scope, agentFile),
    );
    expect(memberView.canChange).toBe(false);
    await expect(
      as("memberA", (scope) => koalaChangeDocumentLevel(db.prisma, scope, agentFile, "pubblico")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("stores the uploader's choice with the file, as an event with name and time", async () => {
    const before = new Date(Date.now() - 1_000);
    const file = await upload("memberA", "riservato");
    const level = await as("memberA", (scope) => koalaDocumentLevel(db.prisma, scope, file.id));
    expect(level).toMatchObject({ level: "riservato", chosen: true, canChange: true });
    expect(level.events).toEqual([
      expect.objectContaining({
        fromLevel: null,
        toLevel: "riservato",
        actorName: "livelli memberA",
      }),
    ]);
    expect(level.events[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    // Nobody may claim another person's upload, nor write the level of a file as an agent.
    const mine = await upload("owner");
    await expect(
      as(
        "memberA",
        (scope) =>
          db.prisma
            .$executeRaw`INSERT INTO koala_artifact_levels ("artifactId","spaceId",level,"uploadedByUserId")
          VALUES (${mine.id},${scope.spaceId},'pubblico',${scope.userId})`,
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      runAsTenant(
        { ...actor("owner"), workPractices: [] },
        () =>
          db.prisma
            .$executeRaw`INSERT INTO koala_artifact_levels ("artifactId","spaceId",level,"uploadedByUserId")
          VALUES (${mine.id},${company.spaceId},'pubblico',${company.people.owner})`,
      ),
    ).rejects.toThrow(/row-level security/);
    // Events are written by the database only.
    await expect(
      as(
        "owner",
        (scope) =>
          db.prisma
            .$executeRaw`INSERT INTO koala_artifact_level_events ("spaceId","artifactId","toLevel","actorName")
          VALUES (${scope.spaceId},${file.id},'pubblico','Finto')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("lets only the uploader, the owner and an administrator change it; every change is an event", async () => {
    const file = await upload("memberA", "privato");
    await expect(
      as("guest", (scope) => koalaChangeDocumentLevel(db.prisma, scope, file.id, "pubblico")),
    ).rejects.toBeInstanceOf(KoalaDataLevelError);
    // Another company person sees the chat's file but is neither uploader nor manager.
    const seen = await as("memberB", (scope) => koalaDocumentLevel(db.prisma, scope, file.id));
    expect(seen.canChange).toBe(true); // memberB is an administrator
    await as("memberA", (scope) =>
      koalaChangeDocumentLevel(db.prisma, scope, file.id, "riservato"),
    );
    await as("memberB", (scope) => koalaChangeDocumentLevel(db.prisma, scope, file.id, "pubblico"));
    await as("owner", (scope) => koalaChangeDocumentLevel(db.prisma, scope, file.id, "privato"));
    const after = await as("memberA", (scope) => koalaDocumentLevel(db.prisma, scope, file.id));
    expect(after.level).toBe("privato");
    expect(after.events.map((event) => [event.fromLevel, event.toLevel, event.actorName])).toEqual([
      ["pubblico", "privato", expect.any(String)],
      ["riservato", "pubblico", "livelli memberB"],
      ["privato", "riservato", "livelli memberA"],
      [null, "privato", "livelli memberA"],
    ]);
    // The uploader stays the uploader: nobody can take the file over by a direct update.
    await expect(
      as(
        "owner",
        (scope) =>
          db.prisma
            .$executeRaw`UPDATE koala_artifact_levels SET "uploadedByUserId" = ${scope.userId}
          WHERE "artifactId" = ${file.id}`,
      ),
    ).rejects.toThrow(/only the level changes/);
    // A plain person who did not upload it cannot change it, even directly in SQL.
    const byOwner = await upload("owner", "pubblico");
    await expect(
      as("memberA", (scope) => koalaChangeDocumentLevel(db.prisma, scope, byOwner.id, "riservato")),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      await as(
        "memberA",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_artifact_levels SET level = 'riservato' WHERE "artifactId" = ${byOwner.id}`,
      ),
    ).toBe(0);
    // Another company does not even see that the file exists.
    await expect(
      as("owner", (scope) => koalaDocumentLevel(db.prisma, scope, file.id), other),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("gives a source of a practice the level its bringer chose; outsiders see nothing", async () => {
    const practice = await as("memberA", (scope) =>
      createKoalaPractice(db.prisma, scope, {
        clientName: "Cliente inventato livelli",
        title: "Pratica inventata livelli",
      }),
    );
    const added = await as("memberA", (scope) =>
      addKoalaSourceVersion(db.prisma, scope, {
        practiceId: practice.id,
        title: "Contratto inventato",
        file: {
          name: "contratto.txt",
          mimeType: "text/plain",
          bytes: Buffer.from("Testo inventato"),
          storageKey: randomUUID(),
        },
        channel: "upload",
        origin: "person",
        broughtByName: "livelli memberA",
        extraction: "done",
        passages: [],
        level: "riservato",
      }),
    );
    const level = await as("memberA", (scope) =>
      koalaDocumentLevel(db.prisma, scope, added.artifactId),
    );
    expect(level).toMatchObject({ level: "riservato", chosen: true, canChange: true });
    await expect(
      as("memberB", (scope) => koalaDocumentLevel(db.prisma, scope, added.artifactId)),
    ).resolves.toMatchObject({ level: "riservato" }); // the administrator sees every practice
    await expect(
      as("guest", (scope) => koalaDocumentLevel(db.prisma, scope, added.artifactId)),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("gives a call the highest level of what it sends, and writes it in the gateway's log", async () => {
    const thread = await newThread();
    const runId = await newRun(thread);
    // An unlabelled chat: Privato, never lower (a Pubblico file does not lower it).
    expect(await koalaRunDataLevel(db.prisma, runId)).toBe("privato");
    const pubblico = await upload("owner", "pubblico", "pubblico.txt");
    await runAsSystem(
      "test fixture: the file goes with a message of the chat",
      () =>
        db.prisma
          .$executeRaw`INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES (${thread},${pubblico.id})`,
    );
    expect(await koalaRunDataLevel(db.prisma, runId)).toBe("privato");
    const riservato = await upload("owner", "riservato", "riservato.txt");
    await runAsSystem(
      "test fixture: a Riservato attachment",
      () =>
        db.prisma
          .$executeRaw`INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES (${thread},${riservato.id})`,
    );
    expect(await koalaRunDataLevel(db.prisma, runId)).toBe("riservato");
    // A helper the run delegated to, in its own chat, carries it too.
    const helperThread = await newThread();
    const helper = await newRun(helperThread, runId);
    expect(await koalaRunDataLevel(db.prisma, helper)).toBe("riservato");
    // A tool result: another chat's history with a Riservato file raises a run, never lowers it.
    const reader = await newRun(await newThread());
    expect(await koalaRunDataLevel(db.prisma, reader)).toBe("privato");
    await koalaRaiseRunLevel(
      db.prisma,
      { id: reader, spaceId: company.spaceId },
      { threadIds: [thread] },
    );
    expect(await koalaRunDataLevel(db.prisma, reader)).toBe("riservato");
    await koalaRaiseRunLevel(
      db.prisma,
      { id: reader, spaceId: company.spaceId },
      { artifactIds: [pubblico.id] },
    );
    expect(await koalaRunDataLevel(db.prisma, reader)).toBe("riservato");
    // Only the worker raises a run's level.
    await expect(
      as("owner", () => db.prisma.$queryRaw`SELECT koala_run_level_raise(${reader}, 'pubblico')`),
    ).rejects.toThrow(/only the worker/);

    // The gateway's log: the run's call is Riservato, a call outside any run Privato.
    const gate = koalaGateway(db.prisma);
    const purpose = `livelli-${randomUUID()}`;
    const call = {
      userId: company.people.owner,
      spaceId: company.spaceId,
      botId: company.botId,
      provider: "local",
      model: "koala-finto",
      method: "api-key" as const,
      endpoint: LOCAL,
      purpose,
    };
    const send = vi.fn(async () => "risposta inventata");
    await runAsTenant(actor("owner"), () => gate.call({ ...call, levelRunId: helper }, send));
    expect(await decision(purpose)).toMatchObject({ dataClass: "riservato", outcome: "completed" });
    await runAsTenant(actor("owner"), () => gate.call(call, send));
    expect(await decision(purpose)).toMatchObject({ dataClass: "privato", outcome: "completed" });
    await runAsTenant(actor("owner"), () => gate.call({ ...call, dataLevel: "pubblico" }, send));
    expect(await decision(purpose)).toMatchObject({ dataClass: "pubblico", outcome: "completed" });
    // The log refuses anything but the three levels.
    await expect(
      runAsSystem(
        "test: an invalid level",
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_model_decisions SET "dataClass" = 'non classificato' WHERE purpose = ${purpose}`,
      ),
    ).rejects.toThrow(/koala_model_decisions_level/);
  });

  it("blocks Riservato towards a provider a fake rule does not admit, with a clear message and no fallback", async () => {
    const thread = await newThread();
    const runId = await newRun(thread);
    const riservato = await upload("owner", "riservato", "bilancio-inventato.txt");
    await runAsSystem(
      "test fixture: a Riservato attachment",
      () =>
        db.prisma
          .$executeRaw`INSERT INTO koala_chats_artifacts ("threadId","artifactId") VALUES (${thread},${riservato.id})`,
    );
    // The fake rule, set by the owner: Riservato only to the local server.
    await as("owner", (scope) =>
      koalaUpdateLevelRule(db.prisma, scope, {
        level: "riservato",
        providers: ["local"],
        euOnly: false,
      }),
    );
    const gate = koalaGateway(db.prisma);
    const purpose = `livelli-regola-${randomUUID()}`;
    const external = {
      userId: company.people.owner,
      spaceId: company.spaceId,
      botId: company.botId,
      provider: "anthropic",
      model: "claude-opus-5-5",
      method: "oauth" as const,
      purpose,
    };
    const send = vi.fn(async () => "risposta inventata");
    // Privato still goes out to the admitted provider: only the level rule decides here.
    await runAsTenant(actor("owner"), () => gate.call(external, send));
    expect(send).toHaveBeenCalledTimes(1);
    const refused = runAsTenant(actor("owner"), () =>
      gate.call({ ...external, levelRunId: runId }, send),
    );
    await expect(refused).rejects.toBeInstanceOf(KoalaLevelDeniedError);
    await expect(refused).rejects.toThrow(
      "Koala Gateway: livello Riservato non ammesso verso anthropic dalla regola dello spazio.",
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(await decision(purpose)).toMatchObject({
      dataClass: "riservato",
      outcome: "denied",
      reason: "livello Riservato non ammesso verso anthropic dalla regola dello spazio",
      usedModel: null,
    });
    const message = await refused.catch((error: Error) => error.message);
    expect(koalaLevelDenialChatText(String(message))).toMatch(
      /^Messaggio non inviato: livello Riservato non ammesso verso anthropic/,
    );
    // The local server the rule admits still answers the same Riservato chat.
    await runAsTenant(actor("owner"), () =>
      gate.call(
        {
          ...external,
          provider: "local",
          model: "koala-finto",
          method: "api-key",
          endpoint: LOCAL,
          levelRunId: runId,
        },
        send,
      ),
    );
    expect(send).toHaveBeenCalledTimes(2);
    // «Solo server in Europa»: a provider whose servers cannot be verified is refused.
    await as("owner", (scope) =>
      koalaUpdateLevelRule(db.prisma, scope, { level: "privato", providers: null, euOnly: true }),
    );
    await expect(runAsTenant(actor("owner"), () => gate.call(external, send))).rejects.toThrow(
      "livello Privato solo su server in Europa",
    );
    // Back to «ammesso» for every level, as today.
    for (const level of ["privato", "riservato"] as const)
      await as("owner", (scope) =>
        koalaUpdateLevelRule(db.prisma, scope, { level, providers: null, euOnly: false }),
      );
    await runAsTenant(actor("owner"), () => gate.call({ ...external, levelRunId: runId }, send));
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("keeps the rule table per space: all «ammesso» at first, changed only by owner and administrators", async () => {
    const rules = await as("memberA", (scope) => koalaLevelRules(db.prisma, scope));
    expect(rules.canChange).toBe(false);
    expect(rules.rules.map((rule) => [rule.level, rule.providers, rule.euOnly])).toEqual([
      ["pubblico", null, false],
      ["privato", null, false],
      ["riservato", null, false],
    ]);
    await expect(
      as("memberA", (scope) =>
        koalaUpdateLevelRule(db.prisma, scope, { level: "pubblico", providers: [], euOnly: true }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      as("guest", (scope) =>
        koalaUpdateLevelRule(db.prisma, scope, { level: "pubblico", providers: [], euOnly: true }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await as("memberB", (scope) => koalaLevelRules(db.prisma, scope))).canChange).toBe(
      true,
    );
    const changed = await as("memberB", (scope) =>
      koalaUpdateLevelRule(db.prisma, scope, {
        level: "pubblico",
        providers: ["xai", "anthropic", "anthropic"],
        euOnly: true,
      }),
    );
    expect(changed).toMatchObject({ providers: ["anthropic", "xai"], euOnly: true });

    // Isolation: the other company sees its own three «ammesso» rules, never these, and cannot
    // change them, not even as its owner, nor by naming this space in a crafted context.
    const theirs = await as("owner", (scope) => koalaLevelRules(db.prisma, scope), other);
    expect(theirs.rules.map((rule) => [rule.providers, rule.euOnly])).toEqual([
      [null, false],
      [null, false],
      [null, false],
    ]);
    const crossed = { spaceId: company.spaceId, userId: other.people.owner };
    expect(
      await runAsTenant(
        crossed,
        () =>
          db.prisma.$queryRaw<
            unknown[]
          >`SELECT * FROM koala_level_rules WHERE "spaceId" = ${company.spaceId}`,
      ),
    ).toEqual([]);
    expect(
      await runAsTenant(
        crossed,
        () =>
          db.prisma
            .$executeRaw`UPDATE koala_level_rules SET "euOnly" = false WHERE "spaceId" = ${company.spaceId}`,
      ),
    ).toBe(0);
    expect(
      await as(
        "owner",
        (scope) =>
          db.prisma
            .$executeRaw`UPDATE koala_level_rules SET "euOnly" = false WHERE "spaceId" = ${company.spaceId} AND "spaceId" <> ${scope.spaceId}`,
        other,
      ),
    ).toBe(0);
    await expect(
      as(
        "owner",
        (scope) =>
          db.prisma.$executeRaw`DELETE FROM koala_level_rules WHERE "spaceId" = ${scope.spaceId}`,
      ),
    ).resolves.toBe(0);
    await expect(
      as(
        "owner",
        (scope) =>
          db.prisma
            .$executeRaw`INSERT INTO koala_level_rules ("spaceId", level) VALUES (${scope.spaceId}, 'pubblico')`,
      ),
    ).rejects.toThrow(/row-level security/);
    // Back to «ammesso».
    await as("owner", (scope) =>
      koalaUpdateLevelRule(db.prisma, scope, { level: "pubblico", providers: null, euOnly: false }),
    );
  });
});
