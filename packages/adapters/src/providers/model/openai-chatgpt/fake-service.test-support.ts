import { createHash, randomUUID } from "node:crypto";
import type { CryptoKey, GenerateKeyPairResult, JWK } from "jose";
import { exportJWK, generateKeyPair, SignJWT } from "jose";

const AUTH = "https://auth.openai.com";
const API = "https://api.openai.com/v1";
const PLAN = "chatgpt.tokens.use.direct";

export const HOST_ID = "11111111-2222-4333-8444-555555555555";

/** Fields the documentation lists as refused, and the overrides it says to remove. */
const REFUSED_FIELDS = [
  "background",
  "conversation",
  "max_output_tokens",
  "max_tool_calls",
  "metadata",
  "moderation",
  "multi_agent",
  "previous_response_id",
  "prompt",
  "prompt_cache_options",
  "prompt_cache_retention",
  "safety_identifier",
  "service_tier",
  "temperature",
  "top_logprobs",
  "top_p",
  "truncation",
  "user",
];

/** Function and custom tools, alone or in a namespace. OpenAI's own tools are all refused. */
const ACCEPTED_TOOLS = new Set(["function", "custom", "namespace", "web_search"]);
const REFUSED_ITEMS = new Set([
  "configuration_update",
  "item_reference",
  "tool_search_call",
  "tool_search_output",
]);

type Person = { sub: string; email: string };
type Grant = { clientId: string; person: Person; scope: string; refresh: string; dead?: string };
type Code = {
  clientId: string;
  person: Person;
  scope: string;
  nonce: string;
  challenge: string;
};
type IdTokenChange = {
  issuer?: string;
  audience?: string;
  nonce?: string;
  expiresAt?: number;
  /** Signed by a key the service never published. */
  forged?: true;
};
type Call = { path: string; body: Record<string, unknown>; authorization: string | null };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

/** Slow to make, and every service in a test file can share them. */
let pairs: Promise<[GenerateKeyPairResult, GenerateKeyPairResult]> | undefined;

/**
 * OpenAI's sign-in for apps as documented on 2026-12-24, errors included. Nothing here reaches
 * the network. https://developers.openai.com/siwc/token-sharing-open-source
 */
export class FakeChatGpt {
  readonly calls: Call[] = [];
  readonly grants: Grant[] = [];
  readonly person: Person = { sub: "user-fake-1", email: "person@example.com" };
  /** What the person allows on the consent page. */
  scope = `openid profile email offline_access resource.invoke ${PLAN}`;
  idToken: IdTokenChange = {};
  models: { slug: string; visibility: string }[] = [
    { slug: "gpt-6.2-sol", visibility: "list" },
    { slug: "gpt-6-luna", visibility: "list" },
    { slug: "gpt-6-astra", visibility: "hide" },
  ];
  /** What the model writes. */
  text = "Done.";
  /** An error the service reports once the answer has begun. */
  failure?: string;
  /** Refresh tokens it was asked to end. */
  readonly revoked: string[] = [];
  /** Answers served before the service's own, by path. */
  readonly outages = new Map<string, (() => Response)[]>();
  private readonly codes = new Map<string, Code>();
  private readonly access = new Map<string, Grant>();

  private constructor(
    private readonly keys: { published: CryptoKey; forged: CryptoKey; jwk: JWK },
  ) {}

  static async create(): Promise<FakeChatGpt> {
    pairs ??= Promise.all([generateKeyPair("RS256"), generateKeyPair("RS256")]);
    const [published, forged] = await pairs;
    const jwk = { ...(await exportJWK(published.publicKey)), kid: "key-1", alg: "RS256" };
    return new FakeChatGpt({ published: published.privateKey, forged: forged.privateKey, jwk });
  }

  /** The address the browser lands on once the person allows access. */
  approve(authorizeUrl: string, person: Person = this.person): string {
    const query = this.checkedAuthorization(authorizeUrl);
    const asked = query.get("client_id") ?? "";
    const clientId = asked === "dynamic_agent_client" ? `app_${randomUUID()}` : asked;
    const code = `code-${randomUUID()}`;
    this.codes.set(code, {
      clientId,
      person,
      scope: this.scope,
      nonce: query.get("nonce") ?? "",
      challenge: query.get("code_challenge") ?? "",
    });
    return this.callback(query, { code, client_id: clientId });
  }

  decline(authorizeUrl: string): string {
    return this.callback(this.checkedAuthorization(authorizeUrl), { error: "access_denied" });
  }

  outage(path: string, ...answers: (() => Response)[]): void {
    this.outages.set(path, answers);
  }

  to(path: string): Call[] {
    return this.calls.filter((call) => call.path === path);
  }

  readonly fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const text = await request.text();
    const form = request.headers.get("content-type")?.includes("form-urlencoded");
    const body = form
      ? Object.fromEntries(new URLSearchParams(text))
      : text
        ? JSON.parse(text)
        : {};
    const path = url.pathname;
    this.calls.push({ path, body, authorization: request.headers.get("authorization") });
    const outage = this.outages.get(path)?.shift();
    if (outage) return outage();
    switch (`${request.method} ${url.origin}${path}`) {
      case `POST ${AUTH}/api/accounts/oauth/token`:
        return body.grant_type === "refresh_token" ? this.refresh(body) : this.exchange(body);
      case `GET ${AUTH}/.well-known/jwks.json`:
        return json(200, { keys: [this.keys.jwk] });
      case `GET ${AUTH}/.well-known/openid-configuration`:
        return json(200, { issuer: AUTH, revocation_endpoint: `${AUTH}/oauth/revoke` });
      case `POST ${AUTH}/oauth/revoke`:
        return this.revoke(body);
      case `GET ${API}/models`:
        return this.admitted(request) ?? json(200, { models: this.models });
      case `POST ${API}/responses`:
        return this.admitted(request) ?? this.respond(body);
      default:
        throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    }
  };

  private checkedAuthorization(authorizeUrl: string): URLSearchParams {
    const url = new URL(authorizeUrl);
    if (url.origin + url.pathname !== `${AUTH}/api/accounts/authorize`)
      throw new Error("Unknown authorization page");
    const query = url.searchParams;
    const fixed: Record<string, string> = {
      response_type: "code",
      redirect_uri: "http://127.0.0.1:1455/auth/callback",
      resource: API,
      code_challenge_method: "S256",
      ext_agent_host_id: `urn:uuid:${HOST_ID}`,
    };
    for (const [name, value] of Object.entries(fixed))
      if (query.get(name) !== value) throw new Error(`Refused ${name}`);
    for (const name of ["client_id", "state", "nonce", "code_challenge"])
      if (!query.get(name)) throw new Error(`Missing ${name}`);
    if (!query.get("scope")?.split(" ").includes(PLAN)) throw new Error("Refused scope");
    // The name is only for a first registration.
    if (query.has("agent_name_hint") !== (query.get("client_id") === "dynamic_agent_client"))
      throw new Error("Refused agent_name_hint");
    return query;
  }

  private callback(query: URLSearchParams, answer: Record<string, string>): string {
    const params = new URLSearchParams({ ...answer, state: query.get("state") ?? "" });
    return `${query.get("redirect_uri")}?${params}`;
  }

  private async exchange(body: Record<string, string>): Promise<Response> {
    const code = this.codes.get(body.code ?? "");
    this.codes.delete(body.code ?? "");
    const challenge = createHash("sha256")
      .update(body.code_verifier ?? "")
      .digest("base64url");
    if (
      !code ||
      code.clientId !== body.client_id ||
      code.challenge !== challenge ||
      body.redirect_uri !== "http://127.0.0.1:1455/auth/callback" ||
      body.resource !== API
    )
      return json(400, { error: "invalid_grant" });
    const grant: Grant = { ...code, refresh: "" };
    this.grants.push(grant);
    return this.issue(grant, code.nonce);
  }

  private async refresh(body: Record<string, string>): Promise<Response> {
    if (body.scope || body.resource !== API) return json(400, { error: "invalid_request" });
    const token = body.refresh_token ?? "";
    const grant = this.grants.find((item) => token.startsWith(`${item.clientId}.`));
    if (!grant) return json(400, { error: "invalid_grant" });
    if (grant.clientId !== body.client_id) return json(401, { error: "invalid_client" });
    if (grant.dead) return json(400, { error: { code: grant.dead } });
    if (grant.refresh !== token) {
      // Reusing a rotated token ends the whole sign-in.
      grant.dead = "refresh_token_invalidated";
      return json(400, { error: { code: "refresh_token_reused" } });
    }
    return this.issue(grant);
  }

  private async issue(grant: Grant, nonce?: string): Promise<Response> {
    grant.refresh = `${grant.clientId}.${randomUUID()}`;
    const access = `access.${randomUUID()}.fake`;
    this.access.set(access, grant);
    const change = this.idToken;
    const idToken = await new SignJWT({
      email: grant.person.email,
      ...(nonce ? { nonce: change.nonce ?? nonce } : {}),
    })
      .setProtectedHeader({ alg: "RS256", kid: "key-1" })
      .setSubject(grant.person.sub)
      .setIssuer(change.issuer ?? AUTH)
      .setAudience(change.audience ?? grant.clientId)
      .setExpirationTime(change.expiresAt ?? Math.floor(Date.now() / 1000) + 3600)
      .sign(change.forged ? this.keys.forged : this.keys.published);
    return json(200, {
      access_token: access,
      refresh_token: grant.refresh,
      id_token: idToken,
      token_type: "Bearer",
      expires_in: 3600,
      scope: grant.scope,
    });
  }

  private revoke(body: Record<string, string>): Response {
    const grant = this.grants.find((item) => item.clientId === body.client_id);
    if (body.token_type_hint !== "refresh_token") return json(400, { error: "invalid_request" });
    this.revoked.push(body.token ?? "");
    if (grant && grant.refresh === body.token) grant.dead = "refresh_token_invalidated";
    return new Response(null, { status: 200 });
  }

  private admitted(request: Request): Response | undefined {
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const grant = this.access.get(token);
    if (!grant || grant.dead) return json(401, { detail: "Unauthorized" });
    if (!grant.scope.split(" ").includes(PLAN))
      return json(403, { error: { code: "chatpass_v2_scope_not_authorized" } });
  }

  private respond(body: Record<string, unknown>): Response {
    const refused = REFUSED_FIELDS.find((field) => field in body);
    if (refused) return unsupported(refused);
    if (body.store !== false || body.stream !== true) return unsupported("store or stream");
    if (!Array.isArray(body.input)) return unsupported("input");
    if (body.input.some((item) => item.role === "system")) return unsupported("system item");
    if (Array.isArray(body.tools) && body.tools.length > 0) return unsupported("tools");
    for (const item of body.input) {
      if (REFUSED_ITEMS.has(item.type)) return unsupported(item.type);
      if (item.type !== "additional_tools") continue;
      const hosted = item.tools.find((tool: { type: string }) => !ACCEPTED_TOOLS.has(tool.type));
      if (hosted) return unsupported(hosted.type);
    }
    const id = `resp_${randomUUID()}`;
    const { text, failure } = this;
    const item = { id: "msg_1", type: "message", role: "assistant", status: "completed" };
    const content = [{ type: "output_text", text, annotations: [] }];
    const events = [
      { type: "response.created", response: { id, status: "in_progress", output: [] } },
      { type: "response.output_item.added", output_index: 0, item: { ...item, content: [] } },
      {
        type: "response.content_part.added",
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        part: { type: "output_text", text: "", annotations: [] },
      },
      {
        type: "response.output_text.delta",
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: text,
      },
      ...(failure
        ? [
            {
              type: "response.failed",
              response: {
                id,
                status: "failed",
                error: { code: failure, message: "The usage limit has been reached" },
              },
            },
          ]
        : [
            { type: "response.output_item.done", output_index: 0, item: { ...item, content } },
            {
              type: "response.completed",
              response: {
                id,
                status: "completed",
                output: [{ ...item, content }],
                usage: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
              },
            },
          ]),
    ];
    return new Response(
      events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  }
}

function unsupported(what: string): Response {
  return json(400, {
    error: {
      code: "subscription_sharing_unsupported_capability",
      message: `Unsupported parameter: ${what}`,
    },
  });
}

/** Runs a sign-in, answering its prompt with whatever `finish` makes of the authorization link. */
export function answering(finish: (authorizeUrl: string) => string) {
  let link = "";
  return {
    signal: new AbortController().signal,
    notify(event: { type: string; url?: string }) {
      link = event.url ?? "";
    },
    prompt: async () => finish(link),
  };
}
