import { describe, expect, it } from "vitest";
import { simpleSend } from "./review.js";
import { sendPhase } from "./send.js";

describe("Home send eligibility", () => {
  it("keeps all five seconds for cancellation and rejects stale recovery", () => {
    const started = Date.UTC(2027, 0, 12, 14, 20);
    const phase = (ms: number) => sendPhase(started + ms, started + 5000);
    expect(phase(200)).toBe("held");
    expect(phase(4999)).toBe("held");
    expect(phase(5000)).toBe("due");
    expect(phase(34999)).toBe("due");
    expect(phase(35000)).toBe("invalid");
  });
  it("keeps disclosures the short card cannot make on the full approval path", () => {
    const mail = {
      account: "Example Mail",
      to: "Ari <ari@example.test>",
      cc: "",
      bcc: "",
      html: false,
      reply: false,
      subject: "Plan",
      body: "Plan for Friday",
      attachments: [],
    };
    expect(simpleSend(mail)).toBe(true);
    expect(simpleSend({ ...mail, to: '"Ari, Example" <ari@example.test>' })).toBe(true);
    for (const change of [
      { account: "" },
      { to: "a@example.test,b@example.test" },
      { to: "Ari, Example <ari@example.test>" },
      { to: "Ari <ari@host>" },
      { to: "Ari \u2067<ari@example.test>" },
      { attachments: [{ name: "plans\u202efdp.exe", previewable: true as const }] },
      { cc: "a@example.test" },
      { bcc: "b@example.test" },
      { html: true },
      { reply: true },
      { attachments: [{ name: "unreadable" }] },
    ]) {
      expect(simpleSend({ ...mail, ...change })).toBe(false);
    }
  });
});
