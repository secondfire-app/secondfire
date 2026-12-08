export const localDictationUnavailable =
  "In questa chat la dettatura funziona solo sul dispositivo, e questo dispositivo non lo supporta";

export const localDictationPermissionDenied =
  "Consenti l’accesso al microfono e al riconoscimento vocale nelle impostazioni del dispositivo.";

type ThreadVoice = { threadId: string; voiceLocalOnly?: boolean };

/** Unavailable or mismatched classification may never enable a remote voice path. */
export async function needsLocalVoice(
  load: () => Promise<ThreadVoice>,
  threadId?: string,
): Promise<boolean> {
  if (!threadId) return true;
  try {
    const thread = await load();
    return thread.voiceLocalOnly !== false || thread.threadId !== threadId;
  } catch {
    return true;
  }
}
