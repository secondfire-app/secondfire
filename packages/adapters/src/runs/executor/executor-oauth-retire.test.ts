import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createRunExecutor,
  testCompanyModelRow,
} from "../../koala-access-executor.test-support.js";
import { serializeModelSecret } from "../../models/model-secret.js";

const SCOPE = { userId: "user-1", spaceId: "ws-1" };
const PROVIDER = "openai-codex";
const MODEL_ID = "gpt-6-luna";

const CONNECTION = "company-codex";
const reconnect = "L’azienda deve ricollegare l’abbonamento.";

function oauthText(access: string, expires: number, accountId = "fixture-account") {
  return serializeModelSecret({
    kind: "oauth",
    credential: { type: "oauth", access, refresh: access + "-refresh", expires, accountId },
    maxTokens: 4096,
  });
}

/** Stateful named grant. The simulated lock can observe a replacement made by another worker. */
function fixture(beforeLock?: () => string) {
  const grant = { provider: PROVIDER, modelId: MODEL_ID };
  const state = { id: "original-secret", ciphertext: oauthText("expired-fixture", 1) };
  const row = () => testCompanyModelRow(SCOPE, grant, state, CONNECTION);
  const personal = vi.fn(() => {
    throw new Error("Personal credentials were consulted");
  });
  const put = vi.fn(async (value: string) => ({ id: "new-secret", ciphertext: value }));
  const remove = vi.fn();
  const update = vi.fn(
    async (args: { where: unknown; data: { secretId: string; ciphertext: string } }) => {
      expect(args.where).toEqual({
        id: CONNECTION,
        secretId: state.id,
        ciphertext: state.ciphertext,
        grantedModels: { some: { modelId: MODEL_ID } },
      });
      state.id = args.data.secretId;
      state.ciphertext = args.data.ciphertext;
    },
  );
  const lock = vi.fn(async (query: TemplateStringsArray, ...values: string[]) => {
    expect(query.join("")).toContain("FOR UPDATE OF c");
    expect(values).toEqual([CONNECTION, MODEL_ID]);
    if (beforeLock) state.ciphertext = beforeLock();
    return [{ secretId: state.id, ciphertext: state.ciphertext }];
  });
  const prisma = {
    organizationModelConnection: {
      findFirst: (args: Parameters<ReturnType<typeof row>["findFirst"]>[0]) =>
        row().findFirst(args),
      findMany: (args: Parameters<ReturnType<typeof row>["findMany"]>[0]) => row().findMany(args),
    },
    userModelCredential: { findFirst: personal, delete: personal },
    secret: { findFirst: personal, update: personal, deleteMany: personal },
    $transaction: (callback: (tx: object) => Promise<unknown>) =>
      callback({
        $queryRaw: lock,
        organizationModelConnection: { update },
      }),
  };
  const executor = createRunExecutor({
    billingEnabled: false,
    prisma,
    secretStore: {
      load: async (ciphertext: string, id: string) => {
        expect(id).toBe(state.id);
        return ciphertext;
      },
      put,
      delete: remove,
    },
  } as unknown as Parameters<typeof createRunExecutor>[0]);
  const resolve = () =>
    executor.resolveConnectedModel(
      SCOPE,
      PROVIDER,
      MODEL_ID,
      undefined,
      true,
      undefined,
      "organization:" + CONNECTION,
    );
  return { state, resolve, lock, put, update, remove, personal };
}

describe("OAuth retirement on a named company grant", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the grant and replaces rejected tokens after invalid_grant", async () => {
    const fetch = vi.fn(async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    vi.stubGlobal("fetch", fetch);
    const f = fixture();
    await expect(f.resolve()).rejects.toThrow(reconnect);
    expect(f.lock).toHaveBeenCalledOnce();
    expect(f.update).toHaveBeenCalledOnce();
    expect(f.put).toHaveBeenCalledWith(expect.any(String), expect.objectContaining(SCOPE), {
      ephemeral: true,
    });
    expect(JSON.parse(f.state.ciphertext)).toEqual({
      kind: "oauth",
      reconnectRequired: true,
      previousAccountId: "fixture-account",
      maxTokens: 4096,
    });
    await expect(f.resolve()).rejects.toThrow(reconnect);
    expect(fetch).toHaveBeenCalledOnce();
    expect(f.remove).not.toHaveBeenCalled();
    expect(f.personal).not.toHaveBeenCalled();
  });

  it.each([
    [500, "temporarily unavailable"],
    [502, "invalid_grant"],
  ] as const)("preserves the connected account and model on HTTP %i", async (status, error) => {
    const fetch = vi.fn(async () => Response.json({ error }, { status }));
    vi.stubGlobal("fetch", fetch);
    const f = fixture();
    const saved = { ...f.state };
    await expect(f.resolve()).rejects.toThrow(new RegExp(String(status)));
    expect(f.state).toEqual(saved);
    expect(f.lock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(f.update).not.toHaveBeenCalled();
    expect(f.put).not.toHaveBeenCalled();
    expect(f.personal).not.toHaveBeenCalled();
  });

  it.each(["fixture-account", "another-account"])(
    "keeps the credential rotated under lock by %s",
    async (accountId) => {
      const replacement = oauthText("rotated-fixture", Date.now() + 3_600_000, accountId);
      const fetch = vi.fn();
      vi.stubGlobal("fetch", fetch);
      const f = fixture(() => replacement);
      if (accountId === "fixture-account")
        await expect(f.resolve()).resolves.toMatchObject({
          oauth: { credential: { access: "rotated-fixture" } },
        });
      else await expect(f.resolve()).rejects.toThrow("Collegamento aziendale revocato.");
      expect(f.lock).toHaveBeenCalledOnce();
      expect(f.state.ciphertext).toBe(replacement);
      expect(fetch).not.toHaveBeenCalled();
      expect(f.put).not.toHaveBeenCalled();
      expect(f.update).not.toHaveBeenCalled();
      expect(f.remove).not.toHaveBeenCalled();
      expect(f.personal).not.toHaveBeenCalled();
    },
  );
});
