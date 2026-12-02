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
      await set("agent", fx.id("bot"), false);
      expect(await visible(fx.runs.automatic)).toBe(false);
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
      const { id } = await proposeKoalaInstallation(fx.db, person("M"), input);
      await proposeKoalaInstallation(
        fx.db,
        { ...fx.runs.N, runId: fx.runs.N.id },
        { ...input, name: "Proposta agente" },
      );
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
