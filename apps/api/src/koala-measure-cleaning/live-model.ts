import {
  contentKeyProviderFromEnv,
  createSecretStore,
  koalaGateway,
  koalaKeeperModelResolver,
  PiAgentRuntime,
  unwrapEnvFromKeyManager,
} from "@rakazo/adapters";
import { createDb } from "@rakazo/db";
import type { ExecutorDeps } from "../../../../packages/adapters/src/runs/executor/executor-deps.js";
import { resolveRunModel } from "../../../../packages/adapters/src/runs/turn/run-model.js";

/**
 * Koala fork, misure della memoria: the settings and the model of a measure command that runs
 * inside an installation (the test copy), on the server side, like the keeper does.
 */
export const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Manca ${name}`);
  return value;
};
/** Read by name, like `need`: this command's settings are not settings of the API process. */
export const optional = (name: string) => process.env[name];
export const say = (line: string) => process.stdout.write(`${line}\n`);
export const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : (process.argv[at + 1] ?? "");
};

/** The keeper's own way to a model: the person's connection, the Gateway, no tools. */
export async function liveModel() {
  const email = need("KOALA_MISURA_PERSONA").trim().toLowerCase();
  await unwrapEnvFromKeyManager();
  // The owner of the database: this command is the operator's, like the product's own CLIs.
  const db = createDb(need("DATABASE_MIGRATION_URL"), { keyProvider: contentKeyProviderFromEnv() });
  const close = async () => {
    await db.prisma.$disconnect();
    await db.pool.end();
  };
  try {
    const user = await db.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error(`Nessun account ${email} in questa installazione.`);
    const member = await db.pool.query<{ spaceId: string }>(
      'select "spaceId" from space_members where "userId" = $1 order by "createdAt" limit 1',
      [user.id],
    );
    const spaceId = member.rows[0]?.spaceId;
    if (!spaceId) throw new Error(`${email} non ha uno spazio.`);
    const runtime = new PiAgentRuntime({ gateway: koalaGateway(db.prisma) });
    const scope = { userId: user.id, spaceId };
    // The model her own chats would use now, on her own connection.
    const connected = await resolveRunModel(
      {
        prisma: db.prisma,
        secretStore: createSecretStore(need("ENCRYPTION_KEY")),
        runtime,
        secrets: [],
      } as unknown as ExecutorDeps,
      scope,
    );
    const model = await koalaKeeperModelResolver({
      prisma: db.prisma,
      runtime,
      resolveConnectedModel: async () => connected,
      candidates: () => [{ provider: connected.provider, id: connected.id }],
    })(scope);
    if (!model) throw new Error("Nessun modello collegato da questa persona.");
    return { model, close };
  } catch (error) {
    await close();
    throw error;
  }
}
