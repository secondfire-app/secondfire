import { randomBytes } from "node:crypto";
import { createLogger, createTestSink, installLogger } from "@secondfire/logging";
import { describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { createSafeRemoteFetch } from "../../../mcp/remote-mcp.js";
import { publishChatAlert } from "../../../runs/lifecycle/run-notifications.js";
import { pendingNotice, webPayload } from "./channel.js";
import { allowedEndpoint, postPush, vapid } from "./transport.js";

const keys = { ...generateVAPIDKeys(), subject: "mailto:admin@example.invalid" };
const subscription = {
  endpoint: "https://web.push.apple.com/fake",
  keys: { p256dh: generateVAPIDKeys().publicKey, auth: randomBytes(16).toString("base64url") },
};
const message = {
  kind: "help" as const,
  title: "private title",
  body: "private chat",
  threadId: "thread",
  botId: "bot",
  sender: { botId: "bot", name: "Luna" },
  badge: 3,
};
const payload = webPayload(message, { kind: "question", messageId: "q" }, "it", "s", false);

describe("web push", () => {
  it("requires the whole key pair and a contact", () => {
    expect(vapid({})).toBeUndefined();
    expect(
      vapid({ WEB_PUSH_PUBLIC_KEY: keys.publicKey, WEB_PUSH_PRIVATE_KEY: keys.privateKey }),
    ).toBeUndefined();
    expect(
      vapid({
        WEB_PUSH_PUBLIC_KEY: keys.publicKey,
        WEB_PUSH_PRIVATE_KEY: keys.privateKey,
        WEB_PUSH_CONTACT: keys.subject,
      }),
    ).toEqual(keys);
  });
  it("sends only a localized label, destination, badge, sound and stable replacement tag", () => {
    expect(payload).toEqual({
      title: "Luna ti ha fatto una domanda",
      path: "/app/bot",
      badge: 3,
      silent: true,
      tag: expect.stringMatching(/^[a-f0-9]{32}$/),
    });
    expect(
      webPayload(
        { ...message, body: "changed" },
        { kind: "question", messageId: "q" },
        "it",
        "s",
        false,
      ),
    ).toEqual(payload);
    expect(
      webPayload(
        { ...message, groupId: "group" },
        { kind: "completion", messageId: "c" },
        "en",
        "s",
        true,
      ),
    ).toMatchObject({ title: "Luna finished a task", path: "/app/g/group", silent: false });
  });
  it("distinguishes questions and approvals and drops answered cards", () => {
    const ask = { kind: "ask", status: "pending", text: "private chat" };
    const notice = (block: object) => pendingNotice({ id: "q", blocks: [block] });
    const deadline = Date.now() + 600000;
    expect(notice({ ...ask, engineExpiresAt: deadline })?.deadline).toBe(deadline);
    expect(notice({ ...ask, secondfireGate: { expiresAt: deadline } })?.deadline).toBe(deadline);
    expect(
      notice({
        kind: "tool_question",
        status: "pending",
        question: { source: "fixture", message: "private", fields: [] },
        expiresAt: new Date(deadline).toISOString(),
        publicKey: "fake",
      })?.deadline,
    ).toBe(deadline);
    expect(notice(ask)?.kind).toBe("question");
    expect(notice({ ...ask, approvalEffectId: "effect" })?.kind).toBe("approval");
    expect(notice({ ...ask, status: "answered" })).toBeUndefined();
  });
  it.each([
    "https://127.0.0.1/push",
    "http://web.push.apple.com/id",
    "https://web.push.apple.com.example.invalid/id",
    "https://web.push.apple.com:8080/id",
    "https://a@web.push.apple.com/id",
  ])("refuses %s", (endpoint) => expect(allowedEndpoint(endpoint)).toBe(false));
  it.each([
    "https://us.push.apple.com/id",
    "https://fcm.googleapis.com/wp/id",
    "https://fcm.googleapis.com/fcm/send/id",
    "https://updates.push.services.mozilla.com/wpush/v2/id",
  ])("accepts %s", (url) => expect(allowedEndpoint(url)).toBe(true));
  it("bounds unresponsive DNS", async () => {
    const request = createSafeRemoteFetch(
      async () => new Response(),
      () => new Promise(() => {}),
    );
    expect(
      await postPush(
        subscription,
        keys,
        payload,
        true,
        async () => true,
        request,
        Date.now() + 60000,
        20,
      ),
    ).toEqual({ retryAt: 0 });
  });
  it("caps storage at the card deadline, respects retry-after and logs only status and service", async () => {
    const sink = createTestSink();
    installLogger(createLogger({ service: "test", sinks: [sink] }));
    let ttl = 0;
    const request = Object.assign(
      async (_url: unknown, init?: RequestInit) => {
        ttl = Number(new Headers(init?.headers).get("TTL"));
        return new Response(null, { status: 429, headers: { "retry-after": "90" } });
      },
      { close: async () => {} },
    );
    const now = Date.now();
    const result = await postPush(
      subscription,
      keys,
      payload,
      true,
      async () => true,
      request,
      now + 600000,
    );
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(600);
    expect(typeof result === "object" && result.retryAt >= now + 90000).toBe(true);
    const logs = JSON.stringify(sink.events);
    expect(logs).toContain("Apple");
    expect(logs).toContain("429");
    for (const secret of [
      subscription.endpoint,
      keys.privateKey,
      subscription.keys.auth,
      payload.title,
    ])
      expect(logs).not.toContain(secret);
  });
  it("rejects a private DNS answer before the transport", async () => {
    let calls = 0;
    const request = createSafeRemoteFetch(
      async () => {
        calls++;
        return new Response();
      },
      async () => [{ address: "127.0.0.1", family: 4 }],
    );
    expect(await postPush(subscription, keys, payload, true, async () => true, request)).toBe(
      "failed",
    );
    expect(calls).toBe(0);
  });
  it.each([
    [201, "sent", 1],
    [302, "failed", 1],
    [404, "gone", 1],
    [410, "gone", 1],
    [429, "retry", 1],
    [503, "retry", 1],
    [0, "retry", 1],
  ] as const)("handles HTTP %s", async (status, result, count) => {
    const requests: RequestInit[] = [];
    const request = Object.assign(
      async (_url: unknown, init?: RequestInit) => {
        requests.push(init!);
        if (!status) throw new Error("offline");
        return new Response(null, {
          status,
          headers: { "retry-after": "0", location: "https://127.0.0.1/" },
        });
      },
      { close: async () => {} },
    );
    const outcome = await postPush(
      subscription,
      keys,
      payload,
      status !== 201,
      async () => true,
      request,
    );
    expect(typeof outcome === "object" ? "retry" : outcome).toBe(result);
    expect(requests).toHaveLength(count);
    const sent = requests[0]!;
    expect(sent.redirect).toBe("manual");
    expect(sent.headers).toMatchObject({
      Urgency: status === 201 ? "normal" : "high",
      TTL:
        status === 201
          ? expect.stringMatching(/^35(99|98)$|^3600$/)
          : expect.stringMatching(/^14399$|^14400$/),
      Topic: payload.tag,
      "Content-Encoding": "aes128gcm",
    });
    const body = Buffer.from(sent.body as Uint8Array);
    expect(body.length).toBeGreaterThan(100);
    expect(body.toString()).not.toContain("private");
    expect(body.toString()).not.toContain("Luna");
  });
});

it("marks only covered alerts for open browsers", async () => {
  const covered: boolean[] = [];
  const events = {
    publishChatAlert: async (_id: string, alert: { webPush?: true }) => {
      covered.push(!!alert.webPush);
    },
  };
  const run = { spaceId: "s", userId: "u" };
  const completion = { ...message, kind: "completion" as const };
  for (const item of [
    completion,
    { ...completion, messageId: "colleague" },
    { ...completion, runId: "task" },
    { ...message, webMessageId: "ask" },
    { ...message, attention: false },
  ]) {
    await publishChatAlert(events, run, item, null);
  }
  expect(covered).toEqual([false, false, true, true, false]);
});

it("warns before a name that holds a reversing mark", () => {
  const marked = { ...message, sender: { botId: "bot", name: "Luna \u202Eanul" } };
  const { title } = webPayload(marked, { kind: "question", messageId: "q" }, "en", "s", false);
  expect(title).toMatch(/^⚠ Segni invisibili · Invisible characters · .*Luna \\u\{202e\}anul/);
  expect(title).not.toContain("\u202E");
});
