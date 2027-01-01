export const localDictationUnavailable =
  "In questa chat la dettatura funziona solo sul dispositivo, e questo dispositivo non lo supporta";

export const localDictationPermissionDenied =
  "Consenti l’accesso al microfono e al riconoscimento vocale nelle impostazioni del dispositivo.";

export const localDictationLanguageDownloadable =
  "In questa chat la dettatura funziona solo sul dispositivo. Scarica la lingua per poter dettare.";

export const localDictationLanguageDownloading =
  "In questa chat la dettatura funziona solo sul dispositivo. Attendi che il download della lingua finisca e riprova.";

export const localReadAloudUnavailable =
  "In questa chat serve una voce disponibile sul dispositivo.";

export const localCallRecognitionUnavailable =
  "In questa chat le chiamate funzionano solo sul dispositivo, e questo dispositivo non supporta il riconoscimento vocale locale.";

export const localCallLanguageMissing =
  "In questa chat le chiamate funzionano solo sul dispositivo. Scarica la lingua del riconoscimento vocale offline nelle impostazioni del dispositivo (Impostazioni > Sistema > Lingue > Riconoscimento vocale) e riprova.";

export const onDeviceDictationLanguageStopped =
  "La dettatura sul dispositivo non include questa lingua. La registrazione non è stata inviata al server. Per usare il server, sceglilo adesso nelle impostazioni vocali e riprova.";

export const onDeviceDictationDownloadStopped =
  "Il modello di dettatura sul dispositivo non è partito. La registrazione non è stata inviata al server. Per usare il server, sceglilo adesso nelle impostazioni vocali e riprova.";

export const onDeviceDictationEngineStopped =
  "La dettatura sul dispositivo non è partita. La registrazione non è stata inviata al server. Per usare il server, sceglilo adesso nelle impostazioni vocali e riprova.";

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
