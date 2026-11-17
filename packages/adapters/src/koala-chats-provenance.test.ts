import { describe, expect, it } from "vitest";
import { koalaChatToolFeatures } from "./koala-chats-provenance.js";

describe("chat sharing warnings use actual tool capabilities", () => {
  it("does not treat a draft or ordinary reading as an action", () => {
    expect(koalaChatToolFeatures("koala_prepare_email", {})).toEqual([]);
    expect(koalaChatToolFeatures("read_email", {})).toEqual([]);
    expect(koalaChatToolFeatures("web_search", {})).toEqual([]);
  });
  it("distinguishes sending, changing files, and computer access", () => {
    expect(koalaChatToolFeatures("send_email", {})).toEqual(["actions", "email"]);
    expect(koalaChatToolFeatures("save_page", { pageId: "existing" })).toEqual([
      "actions",
      "files",
    ]);
    expect(koalaChatToolFeatures("shell", {})).toEqual(["actions", "computer", "email", "files"]);
  });
  it("records memory and activity reads without inventing a write", () => {
    expect(koalaChatToolFeatures("recall_memory", {})).toEqual(["memory"]);
    expect(koalaChatToolFeatures("read_history", {})).toEqual(["activity"]);
  });
});
