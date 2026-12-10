import type {
  AdapterContext,
  MemoryCommitRequest,
  MemoryEditContext,
  MemoryExportRequest,
  MemoryReadRequest,
  MemoryRemoveRequest,
  MemorySearchRequest,
  MemoryStore,
  PortableFile,
  SecretStore,
} from "@rakazo/adapter-kit";
import { ClientError } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { ArkbrainMemoryStore } from "../providers/memory/arkbrain/arkbrain-memory-store.js";
import { spaceMemoryConnection } from "../providers/memory/arkbrain/organization-memory.js";

export class RoutingMemoryStore implements MemoryStore {
  constructor(
    private readonly base: MemoryStore,
    private readonly prisma: PrismaClient,
    private readonly secrets: Pick<SecretStore, "load">,
  ) {}

  describe() {
    return this.base.describe();
  }

  async arkbrain(context: Pick<AdapterContext, "spaceId">, writing = false) {
    const connection = await spaceMemoryConnection(this.prisma, context.spaceId);
    if (!connection) return undefined;
    if (writing && connection.status !== "active")
      throw new ClientError("CONFLICT", "Memory is moving. Wait for the transfer to finish.");
    return new ArkbrainMemoryStore(this.prisma, this.secrets, connection);
  }

  async read(request: MemoryReadRequest, context: AdapterContext) {
    return ((await this.arkbrain(context)) ?? this.base).read(request, context);
  }

  async search(request: MemorySearchRequest, context: AdapterContext) {
    return ((await this.arkbrain(context)) ?? this.base).search(request, context);
  }

  async commit(request: MemoryCommitRequest, context: MemoryEditContext) {
    return ((await this.arkbrain(context, true)) ?? this.base).commit(request, context);
  }

  async remove(request: MemoryRemoveRequest, context: MemoryEditContext) {
    return ((await this.arkbrain(context, true)) ?? this.base).remove(request, context);
  }

  async *exportMarkdown(request: MemoryExportRequest, context: AdapterContext) {
    yield* ((await this.arkbrain(context)) ?? this.base).exportMarkdown(request, context);
  }

  async importMarkdown(files: AsyncIterable<PortableFile>, context: AdapterContext) {
    return ((await this.arkbrain(context, true)) ?? this.base).importMarkdown(files, context);
  }
}
