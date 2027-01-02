import {
  SPEECH_MODEL_UNAVAILABLE,
  SPEECH_MODEL_UNKNOWN,
  speechModelFailure,
  TINYASR_VAD_FILE,
  tinyAsrModelArtifact,
  tinyAsrModelUrl,
} from "@secondfire/core"; // SECONDFIRE: translations
import { bestEffort } from "@secondfire/logging/best-effort";

type NativeTinyAsrModule = {
  readonly isNativeAvailable: boolean;
  decompressGzip(
    srcPath: string,
    dstPath: string,
    expectedSha256: string,
    maxDecompressedBytes: number,
  ): Promise<void>;
  loadModel(asrPath: string, vadPath: string): Promise<void>;
  unloadModel(): Promise<void>;
  start(lang: string): Promise<void>;
  stop(): void;
  abort(): void;
  addListener(
    eventName: "onEvents" | "onVolume" | "onError" | "onEnd",
    listener: (payload: Record<string, unknown>) => void,
  ): { remove: () => void };
};

type ExpoGlobal = typeof globalThis & {
  expo?: { modules?: Record<string, NativeTinyAsrModule | undefined> };
};

export function getNativeTinyAsrModule(): NativeTinyAsrModule | null {
  const mod = (globalThis as ExpoGlobal).expo?.modules?.RakazoTinyAsr;
  return mod ?? null;
}

export function isTinyAsrNativeAvailable(): boolean {
  return Boolean(getNativeTinyAsrModule()?.isNativeAvailable);
}

async function loadFileSystem() {
  return import("expo-file-system");
}

export async function downloadedTinyAsrPackFiles(): Promise<string[]> {
  try {
    const { Directory, Paths } = await loadFileSystem();
    const dir = new Directory(Paths.document, "tinyasr");
    if (!dir.exists) return [];
    return dir
      .list()
      .map((entry) => entry.name)
      .filter((name) => name.endsWith(".tzf"));
  } catch {
    return [];
  }
}

const downloads = new Map<string, Promise<string>>();

/** One download per file at a time: a second one would delete what the first has written. */
function ensureUncompressedFile(file: string): Promise<string> {
  const running = downloads.get(file);
  if (running) return running;
  const download = downloadUncompressedFile(file).finally(() => downloads.delete(file));
  downloads.set(file, download);
  return download;
}

async function downloadUncompressedFile(file: string): Promise<string> {
  const artifact = tinyAsrModelArtifact(file);
  if (!artifact) throw new Error(SPEECH_MODEL_UNKNOWN); // SECONDFIRE: translations
  const { Directory, File, Paths } = await loadFileSystem();
  const dir = new Directory(Paths.document, "tinyasr");
  if (!dir.exists) dir.create({ intermediates: true });
  const target = new File(dir, artifact.file);
  if (target.exists) return target.uri;
  const native = getNativeTinyAsrModule();
  if (!native) throw new Error(SPEECH_MODEL_UNAVAILABLE); // SECONDFIRE: translations
  const gzFile = new File(dir, `${artifact.file}.gz`);
  if (gzFile.exists) gzFile.delete();
  try {
    await File.downloadFileAsync(tinyAsrModelUrl(artifact.file), gzFile, { idempotent: true });
    await native.decompressGzip(
      gzFile.uri,
      target.uri,
      artifact.sha256,
      artifact.maxDecompressedBytes,
    );
  } catch (error) {
    if (target.exists) target.delete();
    throw speechModelFailure(error); // SECONDFIRE: translations
  } finally {
    if (gzFile.exists) gzFile.delete();
  }
  return target.uri;
}

export async function ensureTinyAsrPackDownloaded(
  file: string,
): Promise<{ asrPath: string; vadPath: string }> {
  const [vadPath, asrPath] = await Promise.all([
    ensureUncompressedFile(TINYASR_VAD_FILE),
    ensureUncompressedFile(file),
  ]);
  return { asrPath, vadPath };
}

export async function clearTinyAsrDownloads(): Promise<void> {
  const native = getNativeTinyAsrModule();
  if (native) await bestEffort("unload TinyASR model", native.unloadModel());
  const { Directory, Paths } = await loadFileSystem();
  const dir = new Directory(Paths.document, "tinyasr");
  if (dir.exists) dir.delete();
}
