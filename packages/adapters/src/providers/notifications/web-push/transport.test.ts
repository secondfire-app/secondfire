import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { createSafeRemoteFetch } from "../../../mcp/remote-mcp.js";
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
    [429, "failed", 2],
    [503, "failed", 2],
    [0, "failed", 1],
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
    expect(
      await postPush(subscription, keys, payload, status !== 201, async () => true, request),
    ).toBe(result);
    expect(requests).toHaveLength(count);
    const sent = requests[0]!;
    expect(sent.redirect).toBe("manual");
    expect(sent.headers).toMatchObject({
      Urgency: status === 201 ? "normal" : "high",
      TTL: status === 201 ? "60" : "20",
      Topic: payload.tag,
      "Content-Encoding": "aes128gcm",
    });
    const body = Buffer.from(sent.body as Uint8Array);
    expect(body.length).toBeGreaterThan(100);
    expect(body.toString()).not.toContain("private");
    expect(body.toString()).not.toContain("Luna");
  });
});
