import path from "node:path";

/**
 * Koala fork, file dei risultati in chat (22/11/2026), approved by the owner: a file reached the
 * chat only when the model called attach_file, so an agent that wrote «te l'ho preparato» and did
 * not attach left the person with nothing. At the end of a turn Koala itself, without calling the
 * model, attaches the new result files of that turn. These are the rules, with no I/O: which
 * files count as results, how many go, and which words claim a delivery.
 *
 * The idea comes from the study of Pi Bot (named outputs, delivery reply); nothing is copied: the
 * rules, the lists and the Italian phrases are written here for Koala.
 */

export const KOALA_RESULT_FILES_MAX = 10;

export type KoalaResultFileKind =
  | "document"
  | "sheet"
  | "slides"
  | "image"
  | "page"
  | "audio"
  | "video"
  | "archive";

const KINDS: Record<string, KoalaResultFileKind> = {
  ".pdf": "document",
  ".docx": "document",
  ".odt": "document",
  ".md": "document",
  ".markdown": "document",
  ".txt": "document",
  ".xlsx": "sheet",
  ".xls": "sheet",
  ".csv": "sheet",
  ".ods": "sheet",
  ".pptx": "slides",
  ".odp": "slides",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".gif": "image",
  ".heic": "image",
  ".heif": "image",
  ".html": "page",
  ".htm": "page",
  ".mp3": "audio",
  ".wav": "audio",
  ".ogg": "audio",
  ".m4a": "audio",
  ".mp4": "video",
  ".mov": "video",
  ".zip": "archive",
};

/** Folders of dependencies, caches and builds of tools: what is in them is never a result. */
const WORK_FOLDERS = new Set([
  "node_modules",
  "bower_components",
  "vendor",
  "site-packages",
  "venv",
  "env",
  "__pycache__",
  "pods",
  "target",
  "tmp",
  "temp",
  "cache",
  // Files that came into the chat, copied onto the computer for the agent.
  "attachments",
]);

/** Names an editor or a download leaves while it works. */
const TEMPORARY = [
  /^~/u,
  /^#/u,
  /~$/u,
  /\.(?:tmp|temp|part|partial|crdownload|swp|swo|bak|lock)$/iu,
];

/** The kind of result a file is, by its extension; null for source code and anything else. */
export function koalaResultFileKind(filePath: string): KoalaResultFileKind | null {
  return KINDS[path.posix.extname(filePath).toLowerCase()] ?? null;
}

/** A hidden or temporary name, or a path through a hidden or working folder. */
export function koalaResultFileSkipped(filePath: string): boolean {
  const segments = filePath.split("/").filter(Boolean);
  const name = segments.at(-1) ?? "";
  if (!name || segments.some((segment) => segment.startsWith("."))) return true;
  if (segments.slice(0, -1).some((folder) => WORK_FOLDERS.has(folder.toLowerCase()))) return true;
  return TEMPORARY.some((pattern) => pattern.test(name));
}

/** A folder the search for new files does not enter. */
export function koalaResultFolderSkipped(folderPath: string): boolean {
  return koalaResultFileSkipped(`${folderPath}/x.txt`);
}

export type KoalaResultFileEntry = { path: string; size: number; modified?: number };

/**
 * The result files written since the turn began, newest first. A file whose computer does not
 * report its last change is left out: nothing says it is new.
 */
export function koalaResultFileCandidates<T extends KoalaResultFileEntry>(
  entries: readonly T[],
  sinceMs: number,
): T[] {
  return entries
    .filter(
      (entry) =>
        entry.modified !== undefined &&
        entry.modified >= sinceMs &&
        entry.size > 0 &&
        koalaResultFileKind(entry.path) !== null &&
        !koalaResultFileSkipped(entry.path),
    )
    .toSorted((a, b) => b.modified! - a.modified! || a.path.localeCompare(b.path));
}

/** The newest files that go, at most `max`, and the ones that stay in the folder. */
export function koalaResultFilesLimit<T>(files: readonly T[], max = KOALA_RESULT_FILES_MAX) {
  return { send: files.slice(0, max), rest: files.slice(max) };
}

/** The folder the files left behind are in, as the person reads it; "" is the chat's folder. */
export function koalaResultFilesFolder(paths: readonly string[]): string {
  const folders = paths.map((file) =>
    path.posix
      .dirname(file)
      .split("/")
      .filter((s) => s !== "."),
  );
  const [first = [], ...others] = folders;
  let shared = first.length;
  for (const other of others) {
    let same = 0;
    while (same < shared && same < other.length && other[same] === first[same]) same += 1;
    shared = same;
  }
  return first.slice(0, shared).join("/");
}

/** «Altri N file nella cartella …»: the line for the files over the limit. */
export function koalaResultFilesMoreNote(paths: readonly string[]): string {
  const folder = koalaResultFilesFolder(paths);
  const where = folder ? `nella cartella ${folder}/` : "nella cartella della chat";
  return paths.length === 1 ? `Un altro file ${where}.` : `Altri ${paths.length} file ${where}.`;
}

/** The line for the files too large for the chat. */
export function koalaResultFilesTooLargeNote(paths: readonly string[], limitLabel: string): string {
  const names = paths.map((file) => path.posix.basename(file));
  const shown = names.slice(0, 3).join(", ");
  const more = names.length > 3 ? ` e altri ${names.length - 3}` : "";
  const folder = koalaResultFilesFolder(paths);
  const where = folder ? `nella cartella ${folder}/` : "nella cartella della chat";
  return names.length === 1
    ? `Un file è troppo grande per la chat (oltre ${limitLabel}) e resta ${where}: ${shown}.`
    : `${names.length} file sono troppo grandi per la chat (oltre ${limitLabel}) e restano ${where}: ${shown}${more}.`;
}

export const KOALA_RESULT_FILE_MISSING_NOTE =
  "L'agente ha citato un file che non è stato allegato.";

/** The one fixed reminder Koala sends the agent, inside the same turn. */
export const KOALA_RESULT_FILE_REMINDER =
  "[Promemoria di Koala, non della persona] Hai scritto di aver consegnato un file, ma in questo turno nessun file è arrivato in chat e Koala non ne trova di nuovi nella cartella della chat. Allegalo adesso con attach_file (il percorso del file sul tuo computer), oppure di' chiaramente alla persona che il file non c'è e perché. Non ripetere che è allegato se non lo è.";

// The things an agent says it delivered.
const THING_IT =
  "(?:file|documento|document[oi]|pdf|zip|archivio|foglio|tabella|presentazione|slide|report|rapporto|relazione|immagine|immagini|bozza|preventivo|fattura|contratto|riassunto|csv|excel|word|docx|xlsx|pptx|allegat[oi])";
const THING_EN =
  "(?:file|files|document|pdf|zip|archive|spreadsheet|sheet|presentation|slides|deck|report|image|images|draft|csv|attachment)";

const CLAIMS: RegExp[] = [
  // Italian: «ti ho allegato», «te l'ho allegato», «ho allegato il file», «l'ho allegato».
  /\b(?:t[ei]|v[ei]|gli|le)?\s*(?:l['’]\s*|lo\s+|li\s+)?h[oa]\s+(?:già\s+|appena\s+|ora\s+)?allegat[oiae]\b/iu,
  /\babbiamo\s+allegat[oiae]\b/iu,
  // «in allegato», «qui allegato», «trovi allegato», «è allegato qui sotto».
  /\bin\s+allegato\b/iu,
  /(?<![\p{L}\p{N}])(?:qui|trovi|trovate|è|sono)\s+(?:in\s+)?allegat[oiae]\b/iu,
  // «ho preparato il file», «ti ho preparato il documento», «te l'ho preparato».
  new RegExp(
    `\\b(?:t[ei]|v[ei])?\\s*h[oa]\\s+(?:già\\s+|appena\\s+)?(?:preparato|creato|generato|salvato|esportato)\\s+(?:il|lo|la|i|gli|le|un|uno|una|l['’])\\s*(?:[\\p{L}-]+\\s+){0,2}?${THING_IT}\\b`,
    "iu",
  ),
  /\bt[ei]\s+l['’]\s*ho\s+(?:già\s+|appena\s+)?(?:preparat[oa]|mandat[oa]|inviat[oa]|caricat[oa]|girat[oa])\b/iu,
  // «te lo mando», «te lo invio», «ti mando il file», «ti ho mandato», «ti ho inviato il pdf».
  /\b(?:te|ve)\s+l[oai]\s+(?:mando|invio|allego|giro|carico)\b/iu,
  new RegExp(
    `\\b(?:ti|vi)\\s+(?:mando|invio|allego|giro)\\s+(?:il|lo|la|i|gli|le|un|uno|una|l['’])\\s*(?:[\\p{L}-]+\\s+){0,2}?${THING_IT}\\b`,
    "iu",
  ),
  new RegExp(
    `\\b(?:ti|vi)\\s+ho\\s+(?:già\\s+|appena\\s+)?(?:mandato|inviato|girato|caricato)\\s+(?:il|lo|la|i|gli|le|un|uno|una|l['’])\\s*(?:[\\p{L}-]+\\s+){0,2}?${THING_IT}\\b`,
    "iu",
  ),
  // «ecco il file», «eccoti il documento», «ecco lo zip».
  new RegExp(
    `\\becco(?:ti|vi|lo|la|li|le)?\\s+(?:qui\\s+)?(?:il|lo|la|i|gli|le|l['’])\\s*(?:[\\p{L}-]+\\s+){0,2}?${THING_IT}\\b`,
    "iu",
  ),
  // «puoi scaricarlo», «lo puoi scaricare qui», «scaricalo qui sotto».
  /\b(?:puoi|potete)\s+scaricar(?:lo|la|li|le)\b/iu,
  /\bscarical[oai]\s+(?:qui|da qui|qui sotto)\b/iu,
  // English: «I've attached», «I attached», «attached is», «see attached», «find attached».
  /\b(?:i|we)(?:['’]ve|\s+have)?\s+(?:just\s+|now\s+|also\s+)?attached\b/iu,
  /\b(?:see|find|please find)\s+(?:the\s+)?attached\b/iu,
  /\battached\s+(?:is|are|below|here|you(?:['’]ll| will)? find)\b/iu,
  /\b(?:is|are)\s+attached\b/iu,
  /\bas\s+an\s+attachment\b/iu,
  new RegExp(
    `\\bhere(?:['’]s|\\s+is|\\s+are)\\s+(?:the|your|a)\\s+(?:[\\w-]+\\s+){0,2}?${THING_EN}\\b`,
    "iu",
  ),
  new RegExp(
    `\\b(?:i|we)(?:['’]ve|\\s+have)?\\s+(?:just\\s+)?(?:prepared|created|generated|saved|exported|sent(?:\\s+you)?)\\s+(?:the|your|a|an)\\s+(?:[\\w-]+\\s+){0,2}?${THING_EN}\\b`,
    "iu",
  ),
  /\b(?:i['’]ll|i\s+will|i['’]m|i\s+am)\s+(?:send(?:ing)?|attach(?:ing)?)\s+(?:you\s+)?(?:it|the|your|a|an)\b/iu,
  /\byou\s+can\s+download\s+(?:it|them|the)\b/iu,
];

/** A sentence that says no, asks, or only offers: not a delivery. */
const NOT_A_CLAIM =
  /(?<![\p{L}\p{N}])(?:non|nessun[oa]?|senza|né|mai|se\s+vuoi|se\s+ti\s+serve|se\s+preferisci|vuoi\s+che|volete\s+che|posso|potrei|quando|appena\s+(?:è|sarà|sono|saranno|ho\s+finito|finisco|pront[oaie])|not|no|never|without|unable|cannot|if\s+you|would\s+you|shall\s+i|should\s+i|do\s+you\s+want|can\s+i|could\s+i|once|when)(?![\p{L}\p{N}])|n['’]t(?![\p{L}\p{N}])/iu;

function sentences(text: string): string[] {
  // Code and quoted text are not what the agent says to the person.
  const said = text.replace(/```[\s\S]*?```/gu, " ").replace(/^\s*>.*$/gmu, " ");
  // A dot inside a file name (report.pdf) does not end a sentence.
  return said.match(/(?:[^.!?\n]|\.(?=[\p{L}\p{N}]))+[.!?]*/gu) ?? [];
}

/**
 * Whether the reply says a file was delivered («ti ho allegato», «in allegato», «ho preparato il
 * file», «te lo mando», and the like in Italian and English). Words only: no model is asked.
 */
export function koalaClaimsFileDelivery(text: string): boolean {
  return sentences(text).some((sentence) => {
    const clean = sentence.trim();
    if (!clean || clean.endsWith("?") || NOT_A_CLAIM.test(clean)) return false;
    return CLAIMS.some((claim) => claim.test(clean));
  });
}

/** The file names a reply mentions (report.pdf), lower case, to find one already in the chat. */
export function koalaNamedFiles(text: string): string[] {
  const names = text.match(
    /[\p{L}\p{N}_][\p{L}\p{N}_\-.]{0,120}\.[\p{L}\p{N}]{2,8}(?![\p{L}\p{N}])/gu,
  );
  return [
    ...new Set(
      (names ?? [])
        .map((name) => name.toLowerCase())
        .filter((name) => koalaResultFileKind(name) !== null),
    ),
  ];
}
