import { vi } from "vitest";
import type { RealtimeSocketHandle } from "../../../voice/realtime-ws.js";
import type { openElevenLive } from "./secondfire-live.js";

export const context = {
  operationId: "test",
  traceId: "test",
  spaceId: "space",
  userId: "caller",
  signal: new AbortController().signal,
};

export function elevenFixture() {
  const apiKey = "only-for-fake-rest";
  const signedUrl =
    "wss://api.elevenlabs.io/v1/convai/conversation?agent_id=agent_test&token=temporary";
  const rest = vi.fn(async (_url: string, init: RequestInit) => {
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json(
      init.method === "POST" ? { agent_id: "agent_test" } : { signed_url: signedUrl },
    );
  });
  vi.stubGlobal("fetch", rest);
  const frames: Record<string, unknown>[] = [];
  let receive: (event: unknown) => void = () => {
    throw new Error("No session");
  };
  const connect: NonNullable<Parameters<typeof openElevenLive>[2]> = async (config, _, create) => {
    const socket: RealtimeSocketHandle = {
      send: (frame) => frames.push(frame) > 0,
      finishInput: async () => {},
      markOpened: vi.fn(),
      failBeforeOpen: () => {
        throw new Error("Bad handshake");
      },
      close: async () => config.onClose(true, undefined),
    };
    const session = create(socket);
    receive = (event) => config.onMessage(JSON.stringify(event), socket);
    config.onOpen(socket);
    receive({
      type: "conversation_initiation_metadata",
      conversation_initiation_metadata_event: {
        agent_output_audio_format: "pcm_24000",
        user_input_audio_format: "pcm_24000",
      },
    });
    return session;
  };
  return {
    apiKey,
    rest,
    frames,
    connect,
    emit: (event: unknown) => receive(event),
    hear: (text: string, id: number) =>
      receive({
        type: "user_transcript",
        user_transcription_event: { user_transcript: text, event_id: id },
      }),
  };
}
