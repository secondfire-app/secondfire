import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAsSystem, runAsTenant, withKoalaAccessSubject } from "./database/row-security.js";
import { createKoalaAgentTeamsService } from "./koala-agent-teams.js";
import {
  decideKoalaInstallation,
  koalaInstallationList,
  proposeKoalaInstallation,
} from "./koala-installation-proposals.js";
import { koalaDelegatedOrganization, koalaDelegations } from "./koala-operational-delegations.js";
import {
  assertKoalaRunPermissionsCurrent,
  withKoalaRunPermissions,
} from "./koala-permission-revision.js";
import { koalaResourcePermissions } from "./koala-resource-permissions.js";
import {
  changeKoalaKnowledge,
  koalaKnowledgeAttachment,
  koalaSharedKnowledge,
  shareKoalaKnowledge,
} from "./koala-shared-knowledge.js";
import { createKoalaUseFixture } from "./koala-use.test-support.js";

describe.skipIf(process.env.VERIFY_DATABASE !== "1")(
  "Livelli approvati per l’ufficio su PostgreSQL",
  () => {
    let fx: Awaited<ReturnType<typeof createKoalaUseFixture>>;
    beforeAll(async () => {
      fx = await createKoalaUseFixture();
      await fx.owner.query('UPDATE spaces SET "isDefault"=true WHERE id=$1', [fx.id("space")]);
      for (const key of ["instagram", "linkedin"]) {
        await runAsSystem("seed two distinct profiles with fictitious identifiers", () =>
          fx.db.mcpServer.create({
            data: {
              id: fx.id(key),
              slug: key,
              name: key,
              organizationId: fx.id("space"),
              transport: "streamable_http",
              endpoint: "https://api.postiz.com/mcp-oauth-dynamic",
            },
          }),
        );
        await fx.owner.query(
          'INSERT INTO koala_postiz_profiles ("serverId","organizationId","externalWorkspaceId","externalProfileId") VALUES ($1,$2,$3,$4)',
          [fx.id(key), fx.id("space"), "azienda-inventata", key],
        );
      }
    }, 120_000);
    afterAll(() => fx?.cleanup());
    const person = (name: string) => ({ spaceId: fx.id("space"), userId: fx.id(name) });
    it("ricontrolla i diritti della routine già avviata e di ciascun destinatario", async () => {
      const permissions = koalaResourcePermissions(fx.db);
      const resource = { kind: "tool" as const, resource: fx.id("instagram") };
      const set = (recipient: "person" | "internal" | "agent", who: string, allow = true) =>
        permissions.change(person("T"), { ...resource, recipient, who, allow });
      const visible = (run: typeof fx.runs.M) =>
        withKoalaAccessSubject({ ...run, runId: run.id }, () =>
          runAsSystem("verify as the worker", async () =>
            Boolean(
              await fx.db.mcpServer.findUnique({
                where: { id: resource.resource },
                select: { id: true },
              }),
            ),
          ),
        );
      await set("agent", fx.id("bot"));
      await set("person", fx.id("M"));
      expect(await visible(fx.runs.M)).toBe(true);
      await fx.share("N");
      try {
        expect(await visible(fx.runs.M)).toBe(false);
        await set("person", fx.id("N"));
        expect(await visible(fx.runs.M)).toBe(true);
      } finally {
        await fx.revoke("N");
      }
      await set("internal", "*");
      expect(await visible(fx.runs.automatic)).toBe(true);
      await withKoalaRunPermissions(fx.db, fx.id("space"), async () => {
        await assertKoalaRunPermissionsCurrent();
        await set("agent", fx.id("bot"), false);
        expect(await visible(fx.runs.automatic)).toBe(false);
        await expect(assertKoalaRunPermissionsCurrent()).rejects.toThrow("permessi sono cambiati");
      });
    });
    it("la delega a Instagram non autorizza LinkedIn, una seconda delega o l’uso dopo la revoca", async () => {
      const delegations = koalaDelegations(fx.db);
      const grant = {
        userId: fx.id("M"),
        action: "postiz_connect" as const,
        serverId: fx.id("instagram"),
      };
      const { id } = await delegations.grant(person("T"), grant);
      const connect = (key: string) =>
        runAsTenant(person("M"), () =>
          fx.db.$transaction((tx) =>
            koalaDelegatedOrganization(tx, person("M"), "postiz_connect", fx.id(key), true),
          ),
        );
      expect(await connect("instagram")).toBe(fx.id("space"));
      await expect(connect("linkedin")).rejects.toThrow("delega");
      await expect(
        delegations.grant(person("M"), { ...grant, userId: fx.id("N") }),
      ).rejects.toThrow("delega");
      await delegations.revoke(person("T"), id);
      await expect(connect("instagram")).rejects.toThrow("delega");
    });
    it("delegare la scelta del pagatore non concede il modello nelle chat personali", async () => {
      const delegate = person("M");
      const choose = (choice: string) =>
        withKoalaAccessSubject(delegate, () =>
          runAsSystem("test the practice-model duty under the real request identity", () =>
            fx.db.$transaction(async (tx) => {
              await koalaDelegatedOrganization(tx, delegate, "practice_model", null, true);
              const [row] = await tx.$queryRaw<{ ok: boolean }[]>`
              SELECT koala_choose_practice_model(${delegate.spaceId},${delegate.userId},${choice}) AS ok`;
              return row?.ok;
            }),
          ),
        );
      for (const [key, space] of [
        ["payer-one", "space"],
        ["payer-two", "space"],
        ["payer-other", "other"],
      ] as const) {
        await fx.owner.query(
          'INSERT INTO organization_model_connections(id,"organizationId",provider,"modelId",label,"secretId",ciphertext) VALUES ($1,$2,$3,$4,$1,$5,$6)',
          [fx.id(key), fx.id(space), "fake", "inventato", "fittizio", "dato-inventato"],
        );
      }
      const { id } = await koalaDelegations(fx.db).grant(person("T"), {
        userId: delegate.userId,
        action: "practice_model",
      });
      const options = () =>
        withKoalaAccessSubject(delegate, () =>
          runAsSystem(
            "test the practice model menu",
            () =>
              fx.db.$queryRaw<
                { id: string; selected: boolean }[]
              >`SELECT * FROM koala_practice_model_options(${delegate.spaceId},${delegate.userId})`,
          ),
        );
      const resources = await fx.owner.query<{ id: string; resource: string }>(
        'SELECT id,koala_model_resource(id,"modelId") AS resource FROM organization_model_connections WHERE id=ANY($1)',
        [[fx.id("payer-one"), fx.id("payer-two"), fx.id("payer-other")]],
      );
      const resource = (name: string) =>
        resources.rows.find((row) => row.id === fx.id(name))!.resource;
      expect((await options()).map((row) => row.id)).toEqual([
        resource("payer-one"),
        resource("payer-two"),
      ]);
      expect(await choose(resource("payer-one"))).toBe(true);
      expect(await choose(resource("payer-two"))).toBe(true);
      expect(await choose(resource("payer-other"))).toBe(false);
      expect((await options()).filter((row) => row.selected).map((row) => row.id)).toEqual([
        resource("payer-two"),
      ]);
      expect(
        await runAsTenant(delegate, () =>
          fx.db.organizationModelConnection.findMany({ select: { id: true } }),
        ),
      ).toEqual([]);
      const cid = fx.id("payer-two");
      const update = (model: string, rest: string[]) =>
        fx.owner.query(
          'UPDATE organization_model_connections SET "modelId"=$2,"enabledModelIds"=$3 WHERE id=$1',
          [cid, model, rest],
        );
      await update("nuovo", ["inventato"]);
      expect((await options()).filter((row) => row.selected).map((row) => row.id)).toEqual([
        resource("payer-two"),
      ]);
      expect(await choose(cid)).toBe(false);
      await update("nuovo", []);
      expect((await options()).filter((row) => row.selected)).toEqual([]);
      await update("inventato", ["nuovo"]);
      expect((await options()).filter((row) => row.selected)).toEqual([]);
      await koalaDelegations(fx.db).revoke(person("T"), id);
      expect(await options()).toEqual([]);
      await expect(choose(fx.id("payer-one"))).rejects.toThrow("delega");
    });
    it("concede il singolo modello sulla stessa chiave e richiede una nuova concessione dopo la rimozione", async () => {
      const cid = fx.id("same-key"),
        owner = person("T"),
        member = person("M");
      await fx.owner.query(
        'INSERT INTO organization_model_connections(id,"organizationId",provider,"modelId","enabledModelIds",label,"secretId",ciphertext) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [cid, owner.spaceId, "local", "A", ["B"], "Chiave di prova", "inventato", "fittizio"],
      );
      const service = koalaResourcePermissions(fx.db);
      const records = (await service.list(owner)).resources.filter(
        (item) => item.kind === "model" && item.label.startsWith("Chiave di prova · "),
      );
      expect(records.map((row) => row.label)).toEqual([
        "Chiave di prova · A",
        "Chiave di prova · B",
      ]);
      const grant = (label: string) =>
        service.change(owner, {
          kind: "model",
          resource: records.find((row) => row.label.endsWith(" · " + label))!.resource,
          recipient: "person",
          who: member.userId,
          allow: true,
        });
      const visible = () =>
        withKoalaAccessSubject(member, () =>
          runAsSystem("test the granted model of this member", () =>
            fx.db.koalaCompanyModel.findMany({
              where: { connectionId: cid },
              select: { modelId: true },
              orderBy: { modelId: "asc" },
            }),
          ),
        );
      const changeDefault = (id: string, others: string[]) =>
        fx.owner.query(
          'UPDATE organization_model_connections SET "modelId"=$2,"enabledModelIds"=$3 WHERE id=$1',
          [cid, id, others],
        );
      await grant("A");
      expect(await visible()).toEqual([{ modelId: "A" }]);
      await changeDefault("B", ["A", "C"]);
      expect(await visible()).toEqual([{ modelId: "A" }]);
      const allowed = () =>
        withKoalaAccessSubject(member, () =>
          runAsSystem(
            "test a saved choice",
            () =>
              fx.db.$queryRaw<
                { ok: boolean }[]
              >`SELECT koala_company_role_model_allowed(${cid},${member.userId},${member.spaceId},'local','B') AS ok`,
          ),
        );
      expect(await allowed()).toEqual([{ ok: false }]);
      await grant("B");
      expect(await allowed()).toEqual([{ ok: true }]);
      await changeDefault("B", ["C"]);
      await changeDefault("A", ["B", "C"]);
      expect(await visible()).toEqual([{ modelId: "B" }]);
    });
    it("un collegamento compatibile conserva i modelli in uso, anche in un’altra scelta della persona", async () => {
      const org = fx.id("space"),
        owner = person("T"),
        connection = fx.id("compat"),
        other = fx.id("compat-other");
      const provider = "openai-compatible";
      await fx.owner.query(
        'INSERT INTO organization_model_connections(id,"organizationId",provider,"modelId",label,"secretId",ciphertext,"enabledModelIds") VALUES ($1,$2,$3,$4,$1,$5,$6,$7)',
        [connection, org, provider, "testo", "fittizio", "dato-inventato", ["immagini"]],
      );
      const blocked = () =>
        withKoalaAccessSubject(owner, () =>
          runAsSystem("test removed company model assignments", async () => {
            const [row] = await fx.db.$queryRaw<{ blocked: boolean }[]>`
          SELECT koala_company_model_has_pins(${org},${owner.userId},${connection},ARRAY['testo'],NULL) AS blocked`;
            return row?.blocked;
          }),
        );
      expect(await blocked()).toBe(false);
      await runAsTenant(owner, () =>
        fx.db.bot.update({
          where: { id: fx.id("bot") },
          data: { modelProvider: provider, modelId: "immagini" },
        }),
      );
      expect(await blocked()).toBe(true);
      await fx.owner.query(
        'INSERT INTO organization_model_connections(id,"organizationId",provider,"modelId",label,"secretId",ciphertext) VALUES ($1,$2,$3,$4,$1,$5,$6)',
        [other, org, provider, "immagini", "fittizio", "dato-inventato"],
      );
      expect(await blocked()).toBe(false);
      await runAsSystem("seed the explicit company role assignment", () =>
        fx.db.userModelRoleChoice.create({
          data: {
            userId: owner.userId,
            role: "approval",
            position: 0,
            provider,
            modelId: "immagini",
            organizationConnectionId: connection,
          },
        }),
      );
      expect(await blocked()).toBe(true);
    });
    it("un ospite legge soltanto il documento assegnato direttamente anche con un ruolo composto", async () => {
      const guest = person("H");
      const doc = fx.id("documento-concesso"),
        other = fx.id("documento-ufficio");
      for (const id of [doc, other])
        await fx.owner.query(
          'INSERT INTO artifacts(id,"spaceId","userId",name,"mimeType",size,hash,"storageKey") VALUES($1,$2,$3,$1,$4,1,$5,$6)',
          [id, guest.spaceId, fx.id("T"), "text/plain", "inventato", "fittizio"],
        );
      const grants = koalaResourcePermissions(fx.db);
      const read = () =>
        runAsTenant(guest, () =>
          fx.db.artifact.findMany({ where: { id: { in: [doc, other] } }, select: { id: true } }),
        );
      await fx.owner.query('UPDATE space_members SET role=$1 WHERE "spaceId"=$2 AND "userId"=$3', [
        "guest,admin",
        guest.spaceId,
        guest.userId,
      ]);
      try {
        expect(await read()).toEqual([]);
        await grants.change(person("T"), {
          kind: "document",
          resource: other,
          recipient: "internal",
          who: "*",
          allow: true,
        });
        await grants.change(person("T"), {
          kind: "document",
          resource: doc,
          recipient: "person",
          who: guest.userId,
          allow: true,
        });
        expect(await read()).toEqual([{ id: doc }]);
        expect(await koalaSharedKnowledge(fx.db, guest)).toEqual([]);
        await grants.change(person("T"), {
          kind: "document",
          resource: doc,
          recipient: "person",
          who: guest.userId,
          allow: false,
        });
        expect(await read()).toEqual([]);
      } finally {
        await fx.owner.query(
          'UPDATE space_members SET role=$1 WHERE "spaceId"=$2 AND "userId"=$3',
          ["member", guest.spaceId, guest.userId],
        );
      }
    });
    it("mantiene privata una fonte storica con blocchi illeggibili", async () => {
      const scope = person("M");
      const source = await runAsSystem("test: create incomplete historical message", async () => {
        const { threadId } = await fx.db.message.findUniqueOrThrow({
          where: { id: fx.runs.M.sourceMessageId! },
          select: { threadId: true },
        });
        return fx.db.message.create({
          data: {
            threadId,
            seq: 90001,
            role: "user",
            authorUserId: scope.userId,
            blocks: [{ kind: "text", text: "Estratto inventato" }, 7],
          },
        });
      });
      await expect(
        shareKoalaKnowledge(
          fx.db,
          scope,
          {
            messageId: source.id,
            kind: "extract",
            teamId: null,
            confirmed: true,
            topic: "Fonte incompleta",
            text: "Estratto inventato",
            attachmentIds: [],
          },
          1024,
          async () => {
            throw new Error("Nessun allegato selezionato");
          },
        ),
      ).rejects.toThrow("Questa voce non è disponibile");
      expect(
        (await koalaSharedKnowledge(fx.db, person("N"))).some(
          (entry) => entry.topic === "Fonte incompleta",
        ),
      ).toBe(false);
    });
    it("pubblica solo l’estratto confermato, conserva le correzioni, permette il ritiro solo all’autore", async () => {
      const share = {
        messageId: fx.runs.M.sourceMessageId!,
        kind: "extract" as const,
        teamId: null,
        confirmed: true as const,
        topic: "Preventivo",
        attachmentIds: [],
        text: "Invented",
      };
      const publish = (s: ReturnType<typeof person>, text: string) =>
        shareKoalaKnowledge(fx.db, s, { ...share, text }, 1024, async () => {
          throw new Error("Nessun allegato selezionato");
        });
      await expect(publish(person("N"), share.text)).rejects.toThrow();
      await expect(publish(person("M"), "frase assente")).rejects.toThrow("estratto");
      const { id } = await publish(person("M"), share.text);
      const read = async (name: string) =>
        (await koalaSharedKnowledge(fx.db, person(name))).find((entry) => entry.id === id);
      expect(await read("N")).toMatchObject({
        body: "Invented",
        canEdit: false,
        canWithdraw: false,
        files: [],
      });
      expect(
        await runAsTenant(person("N"), () =>
          fx.db.message.findUnique({ where: { id: share.messageId } }),
        ),
      ).toBeNull();
      await changeKoalaKnowledge(fx.db, person("A"), {
        id,
        revision: 1,
        text: "Preventivo confermato",
        withdraw: false,
      });
      expect((await read("N"))?.history.map((v) => v.body)).toEqual([
        "Preventivo confermato",
        "Invented",
      ]);
      await expect(
        changeKoalaKnowledge(fx.db, person("A"), { id, revision: 2, withdraw: true }),
      ).rejects.toThrow();
      await changeKoalaKnowledge(fx.db, person("M"), { id, revision: 2, withdraw: true });
      expect(await read("N")).toBeUndefined();
      expect((await read("M"))?.history).toHaveLength(3);
    });
    it("applica l’ultimo insegnamento del team, avvisa del conflitto e mantiene privati fonte e allegati esclusi", async () => {
      const scope = person("M");
      const team = await createKoalaAgentTeamsService(fx.db).create(person("T"), {
        name: "Team ordini",
        botIds: [fx.id("bot")],
        leaderBotId: fx.id("bot"),
      });
      const data = Buffer.from("Allegato inventato.");
      const files = await runAsSystem(
        "test: two independent attachments on one private message",
        async () => {
          const rows = [];
          for (const label of ["scelto", "escluso"])
            rows.push(
              await fx.db.artifact.create({
                data: {
                  ...scope,
                  botId: fx.id("bot"),
                  name: label + ".txt",
                  mimeType: "text/plain",
                  size: data.length,
                  hash: createHash("sha256").update(data).digest("hex"),
                  storageKey: fx.id(label),
                },
              }),
            );
          await fx.db.message.update({
            where: { id: fx.runs.M.sourceMessageId! },
            data: {
              blocks: [
                { kind: "text", text: "Consegna martedì oppure giovedì." },
                ...rows.map((file) => ({
                  kind: "file",
                  artifactId: file.id,
                  name: file.name,
                  mimeType: file.mimeType,
                  size: file.size,
                })),
              ],
            },
          });
          return rows;
        },
      );
      const publish = (text: string, attachmentIds: string[]) =>
        shareKoalaKnowledge(
          fx.db,
          scope,
          {
            messageId: fx.runs.M.sourceMessageId!,
            kind: "teaching",
            teamId: team.id,
            confirmed: true,
            topic: "Consegna",
            attachmentIds,
            text,
          },
          4096,
          async () => data,
        );
      const old = await publish("martedì", [files[0]!.id]);
      const next = await publish("giovedì", []);
      const rows = await koalaSharedKnowledge(fx.db, person("N"));
      expect(rows.find((row) => row.id === old.id)).toMatchObject({
        current: false,
        conflict: true,
        files: [{ name: "scelto.txt" }],
      });
      expect(rows.find((row) => row.id === next.id)).toMatchObject({
        current: true,
        conflict: true,
        body: "giovedì",
      });
      const published = rows.find((row) => row.id === old.id)!;
      expect(
        (await koalaKnowledgeAttachment(fx.db, person("N"), old.id, published.files[0]!.id)).base64,
      ).toBe(data.toString("base64"));
      await expect(
        koalaKnowledgeAttachment(fx.db, person("H"), old.id, published.files[0]!.id),
      ).rejects.toThrow();
      expect(
        (await koalaSharedKnowledge(fx.db, person("H"))).some((row) => row.topic === "Consegna"),
      ).toBe(false);
      expect(
        (await koalaSharedKnowledge(fx.db, { ...fx.runs.N, runId: fx.runs.N.id }, true))
          .filter((row) => row.topic === "Consegna")
          .map((row) => row.body),
      ).toEqual(["giovedì"]);
    });
    it("una persona e un agente propongono senza installare, decide l’amministratore", async () => {
      const input = {
        kind: "plugin" as const,
        source: "https://example.test/azienda/prova",
        name: "Raccolta inventata",
      };
      const member = person("M"),
        agent = { ...fx.runs.N, runId: fx.runs.N.id };
      const { id } = await withKoalaAccessSubject(member, () =>
        proposeKoalaInstallation(fx.db, member, input),
      );
      const proposed = await withKoalaAccessSubject(agent, () =>
        proposeKoalaInstallation(fx.db, agent, { ...input, name: "Proposta agente" }),
      );
      const submitted = (actor: typeof member | typeof agent, target: string) =>
        withKoalaAccessSubject(actor, () =>
          runAsSystem(
            "test signed proposal visibility",
            () =>
              fx.db.$queryRaw<
                { id: string }[]
              >`SELECT id FROM koala_installation_proposals WHERE id=${target}`,
          ),
        );
      expect(await submitted(member, id)).toEqual([{ id }]);
      expect(await submitted(agent, proposed.id)).toEqual([proposed]);
      expect(await submitted(agent, id)).toEqual([]);
      expect(await submitted(person("N"), id)).toEqual([]);
      expect(await submitted(person("T"), id)).toEqual([{ id }]);
      expect(
        (await koalaInstallationList(fx.db, person("T"))).filter(
          (row) => row.source === input.source,
        ),
      ).toHaveLength(2);
      expect((await koalaInstallationList(fx.db, person("N"))).some((row) => row.id === id)).toBe(
        false,
      );
      await expect(
        runAsTenant(person("M"), () =>
          fx.db.$transaction((tx) => decideKoalaInstallation(tx, person("M"), id)),
        ),
      ).rejects.toThrow();
      await runAsTenant(person("T"), () =>
        fx.db.$transaction((tx) => decideKoalaInstallation(tx, person("T"), id)),
      );
      expect(
        (await koalaInstallationList(fx.db, person("M"))).find((row) => row.id === id)?.status,
      ).toBe("refused");
      expect(
        await runAsSystem("verify proposals create no tool or connector", () =>
          fx.db.capabilityInstall.count({ where: { source: input.source } }),
        ),
      ).toBe(0);
    });
  },
);
