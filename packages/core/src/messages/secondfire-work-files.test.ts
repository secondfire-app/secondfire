import { artifactPreviewKind } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import {
  attachmentComputerPath,
  attachmentStoredName,
  inferAttachmentMimeType,
  validateAttachmentMimeType,
} from "./attachments.js";

describe("work attachments", () => {
  it.each([
    undefined,
    "",
    "application/octet-stream",
    "application/xml",
    "Text/XML; charset=UTF-8",
    "text/plain",
  ])("recognizes an XML document with reported type %s", (reported) => {
    const type = inferAttachmentMimeType("ordine.XML", reported);
    expect(type).toBe("application/xml");
    expect(artifactPreviewKind(type!)).toBe("text");
    expect(attachmentComputerPath("file", type!)).toBe("attachments/file.xml");
  });

  it.each([
    ["tabella.tsv", "text/tab-separated-values", "text"],
    ["config.yaml", "application/yaml", "text"],
    ["relazione.odt", "application/vnd.oasis.opendocument.text", "none"],
    ["budget.ods", "application/vnd.oasis.opendocument.spreadsheet", "none"],
    ["slide.odp", "application/vnd.oasis.opendocument.presentation", "none"],
    ["documento.rtf", "application/rtf", "none"],
    ["ordine.xml.p7m", "application/pkcs7-mime", "none"],
    ["riunione.ics", "text/calendar", "text"],
    ["contatto.vcf", "text/vcard", "text"],
  ])("keeps %s as a file with its own extension", (name, mimeType, preview) => {
    expect(inferAttachmentMimeType(name, "application/octet-stream")).toBe(mimeType);
    validateAttachmentMimeType(mimeType);
    expect(artifactPreviewKind(mimeType)).toBe(preview);
    expect(attachmentStoredName(name, mimeType)).toBe(name);
    expect(attachmentComputerPath("file", mimeType)).toBe(
      `attachments/file${name.slice(name.lastIndexOf("."))}`,
    );
  });

  it("preserves YAML aliases and gives unnamed XML downloads a safe suffix", () => {
    expect(inferAttachmentMimeType("config.yml", "application/x-yaml")).toBe("application/yaml");
    expect(attachmentStoredName("config.yml", "application/yaml")).toBe("config.yml");
    expect(inferAttachmentMimeType("ordine", "text/xml")).toBe("application/xml");
    expect(attachmentStoredName("ordine", "application/xml")).toBe("ordine.xml");
  });

  it("does not generalize XML support to active or unknown file types", () => {
    expect(inferAttachmentMimeType("drawing.svg", "image/svg+xml")).toBeNull();
    expect(inferAttachmentMimeType("unknown.bin", "application/octet-stream")).toBeNull();
    expect(inferAttachmentMimeType("macro.docm", "application/xml")).toBeNull();
  });
});
