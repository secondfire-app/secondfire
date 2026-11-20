import type { Api, Context, Model, SimpleStreamOptions } from "@earendil-works/pi-ai";
import { canonicalPiProviderId } from "@rakazo/contracts";

/**
 * Koala fork, 20/11/2026: a chat attachment read without a computer (read_attachment) reaches a
 * model that reads PDFs as the PDF itself. Pi has no document part, so the tool hands the PDF as
 * an image part with the PDF type; just before the request leaves, the provider's own payload is
 * rewritten so the part becomes that API's document block. Nothing else changes: the call still
 * goes through Koala Gateway with its run's level, and is recorded there.
 */
export const KOALA_PDF_MIME_TYPE = "application/pdf";
/** Koala Gateway purpose of a call that sends a PDF document. */
export const KOALA_PDF_READING_PURPOSE = "lettura dei PDF";
/** What a model that cannot read the PDF gets in its place, so the agent knows how to go on. */
export const KOALA_DOCUMENT_NOT_SENT =
  "[The PDF document was not sent: this model cannot read PDF documents. To read it, call read_attachment again with as_text true.]";

/**
 * Whether the run's model reads PDF documents, from its provider, when the tool runs. Claude
 * (Anthropic API, key or subscription) and OpenAI's own API do; any other provider gets the text.
 * Every request checks its actual model again (koalaModelReadsPdf), backups included.
 */
export function koalaProviderReadsPdf(provider: string | null | undefined): boolean {
  const id = canonicalPiProviderId(provider?.trim() ?? "");
  return id === "anthropic" || id === "openai" || id === "azure";
}

export function koalaModelReadsPdf(model: Pick<Model<Api>, "api" | "provider" | "input">): boolean {
  if (!model.input.includes("image")) return false;
  const provider = canonicalPiProviderId(model.provider);
  return (
    (model.api === "anthropic-messages" && provider === "anthropic") ||
    (model.api === "openai-responses" && provider === "openai") ||
    model.api === "azure-openai-responses"
  );
}

type Part = { type?: unknown; mimeType?: unknown };
const isDocumentPart = (part: unknown): boolean =>
  typeof part === "object" &&
  part !== null &&
  (part as Part).type === "image" &&
  (part as Part).mimeType === KOALA_PDF_MIME_TYPE;

export function koalaContextHasDocument(context: Pick<Context, "messages">): boolean {
  return context.messages.some(
    (message) => Array.isArray(message.content) && message.content.some(isDocumentPart),
  );
}

/** For a model that cannot read the PDF, each PDF part becomes the note; other models keep it. */
export function koalaDocumentsForModel(
  context: Context,
  model: Pick<Model<Api>, "api" | "provider" | "input">,
): Context {
  if (koalaModelReadsPdf(model) || !koalaContextHasDocument(context)) return context;
  return {
    ...context,
    messages: context.messages.map((message) =>
      Array.isArray(message.content) && message.content.some(isDocumentPart)
        ? ({
            ...message,
            content: message.content.map((part) =>
              isDocumentPart(part) ? { type: "text", text: KOALA_DOCUMENT_NOT_SENT } : part,
            ),
          } as typeof message)
        : message,
    ),
  };
}

const PDF_DATA_URL = `data:${KOALA_PDF_MIME_TYPE};base64,`;

type Json = Record<string, unknown>;
const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** One block of the provider payload as that API's document block, or undefined if not a PDF. */
function documentBlock(api: string, block: Json): Json | undefined {
  if (api === "anthropic-messages") {
    const source = block.source;
    if (block.type !== "image" || !isRecord(source) || source.media_type !== KOALA_PDF_MIME_TYPE)
      return undefined;
    const { type: _image, ...rest } = block;
    return { type: "document", ...rest };
  }
  if (
    block.type === "input_image" &&
    typeof block.image_url === "string" &&
    block.image_url.startsWith(PDF_DATA_URL)
  )
    return { type: "input_file", filename: "allegato.pdf", file_data: block.image_url };
  return undefined;
}

/** A copy of the payload with every PDF image block rewritten; untouched branches are shared. */
export function koalaDocumentPayload(api: string, payload: unknown): unknown {
  if (Array.isArray(payload)) {
    let changed = false;
    const next = payload.map((item) => {
      const rewritten = koalaDocumentPayload(api, item);
      if (rewritten !== item) changed = true;
      return rewritten;
    });
    return changed ? next : payload;
  }
  if (!isRecord(payload)) return payload;
  const document = documentBlock(api, payload);
  if (document) return document;
  let changed = false;
  const next: Json = {};
  for (const [key, value] of Object.entries(payload)) {
    // Base64 data and text never hold blocks: skip walking long strings.
    const rewritten = typeof value === "object" ? koalaDocumentPayload(api, value) : value;
    if (rewritten !== value) changed = true;
    next[key] = rewritten;
  }
  return changed ? next : payload;
}

/** Stream options whose payload hook turns the run's PDF parts into document blocks first. */
export function withKoalaDocuments<O extends SimpleStreamOptions>(
  model: Pick<Model<Api>, "api" | "provider" | "input">,
  options: O,
): O {
  if (!koalaModelReadsPdf(model)) return options;
  return {
    ...options,
    async onPayload(payload, requestedModel) {
      const rewritten = koalaDocumentPayload(model.api, payload);
      const replacement = await options.onPayload?.(rewritten, requestedModel);
      if (replacement !== undefined) return replacement;
      return rewritten === payload ? undefined : rewritten;
    },
  };
}
