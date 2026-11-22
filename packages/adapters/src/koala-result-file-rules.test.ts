import { describe, expect, it } from "vitest";
import {
  KOALA_RESULT_FILES_MAX,
  koalaClaimsFileDelivery,
  koalaNamedFiles,
  koalaResultFileCandidates,
  koalaResultFileKind,
  koalaResultFileSkipped,
  koalaResultFilesFolder,
  koalaResultFilesLimit,
  koalaResultFilesMoreNote,
  koalaResultFilesTooLargeNote,
} from "./koala-result-file-rules.js";

describe("koala result files: which files are results", () => {
  it.each([
    ["relazione.pdf", "document"],
    ["Preventivo Rossi.docx", "document"],
    ["lettera.odt", "document"],
    ["note.md", "document"],
    ["elenco.txt", "document"],
    ["fatture.xlsx", "sheet"],
    ["fatture.csv", "sheet"],
    ["conti.ods", "sheet"],
    ["pitch.pptx", "slides"],
    ["pitch.odp", "slides"],
    ["logo.PNG", "image"],
    ["foto.jpeg", "image"],
    ["anteprima.html", "page"],
    ["voce.mp3", "audio"],
    ["demo.mp4", "video"],
    ["sito.zip", "archive"],
  ])("%s is a %s", (name, kind) => {
    expect(koalaResultFileKind(name)).toBe(kind);
  });

  it.each([
    "script.py",
    "index.ts",
    "main.js",
    "style.css",
    "dati.json",
    "Makefile",
    "build.sh",
    "query.sql",
    "config.yaml",
  ])("%s is source or working material, not a result", (name) => {
    expect(koalaResultFileKind(name)).toBeNull();
  });

  it.each([
    ".bozza.pdf",
    ".koala-file-della-chat.json",
    ".cache/report.pdf",
    "progetto/.git/descrizione.txt",
    "~$preventivo.docx",
    "report.pdf.part",
    "foglio.xlsx.tmp",
    "#appunti.md#",
    "note.txt~",
    "sito/node_modules/pkg/README.md",
    "venv/lib/site-packages/x/LICENSE.txt",
    "vendor/lib/readme.md",
    "attachments/cmabc123.pdf",
    "tmp/prova.png",
  ])("%s never leaves on its own", (name) => {
    expect(koalaResultFileSkipped(name)).toBe(true);
  });

  it.each(["relazione.pdf", "consegne/sito.zip", "shared/brief.md", "Report 2026/q3.xlsx"])(
    "%s may leave",
    (name) => {
      expect(koalaResultFileSkipped(name)).toBe(false);
    },
  );
});

describe("koala result files: new in the turn, and how many", () => {
  const since = 1_000_000;
  const file = (path: string, modified?: number, size = 10) => ({ path, size, modified });

  it("keeps the result files changed since the turn began, newest first", () => {
    const picked = koalaResultFileCandidates(
      [
        file("vecchio.pdf", since - 1),
        file("nuovo.docx", since + 5),
        file("sito.zip", since + 9),
        file("script.py", since + 9),
        file(".nascosto.pdf", since + 9),
        file("node_modules/x/readme.md", since + 9),
        file("senza-data.pdf"),
        file("vuoto.txt", since + 9, 0),
        file("al-via.csv", since),
      ],
      since,
    );
    expect(picked.map((entry) => entry.path)).toEqual(["sito.zip", "nuovo.docx", "al-via.csv"]);
  });

  it("sends at most ten, the newest, and leaves the others in the folder", () => {
    const files = Array.from({ length: 12 }, (_, index) =>
      file(`consegne/file-${String(index).padStart(2, "0")}.txt`, since + index),
    );
    const { send, rest } = koalaResultFilesLimit(koalaResultFileCandidates(files, since));
    expect(send).toHaveLength(KOALA_RESULT_FILES_MAX);
    expect(send[0]?.path).toBe("consegne/file-11.txt");
    expect(rest.map((entry) => entry.path)).toEqual([
      "consegne/file-01.txt",
      "consegne/file-00.txt",
    ]);
    expect(koalaResultFilesMoreNote(rest.map((entry) => entry.path))).toBe(
      "Altri 2 file nella cartella consegne/.",
    );
  });

  it("names the folder the person finds the other files in", () => {
    expect(koalaResultFilesFolder(["a.txt", "b/c.txt"])).toBe("");
    expect(koalaResultFilesFolder(["out/a.txt", "out/b/c.txt"])).toBe("out");
    expect(koalaResultFilesMoreNote(["a.txt"])).toBe("Un altro file nella cartella della chat.");
    expect(koalaResultFilesMoreNote(["a.txt", "b.txt", "c/d.txt"])).toBe(
      "Altri 3 file nella cartella della chat.",
    );
  });

  it("says which files are too large for the chat", () => {
    expect(koalaResultFilesTooLargeNote(["video/demo.mp4"], "10 MB")).toBe(
      "Un file è troppo grande per la chat (oltre 10 MB) e resta nella cartella video/: demo.mp4.",
    );
    expect(koalaResultFilesTooLargeNote(["a.zip", "b.zip", "c.zip", "d.zip"], "10 MB")).toBe(
      "4 file sono troppo grandi per la chat (oltre 10 MB) e restano nella cartella della chat: a.zip, b.zip, c.zip e altri 1.",
    );
  });
});

describe("koala result files: «te l'ho allegato»", () => {
  it.each([
    "Ti ho allegato il preventivo.",
    "Te l'ho allegato qui sotto.",
    "Te l'ho appena allegato.",
    "Ho allegato il file con le fatture.",
    "L'ho allegato alla chat.",
    "Trovi tutto in allegato.",
    "Il report è allegato qui sotto.",
    "Ho preparato il file che mi hai chiesto.",
    "Ti ho preparato il documento con le tre proposte.",
    "Te l'ho preparato: sono tre pagine.",
    "Ho creato il file sito.zip con tutte le pagine.",
    "Ho generato il PDF della relazione.",
    "Te lo mando subito.",
    "Te lo invio adesso.",
    "Ti mando il file.",
    "Ti ho inviato il foglio aggiornato.",
    "Ecco il file.",
    "Eccoti il documento finale.",
    "Lo zip è pronto, puoi scaricarlo.",
    "I've attached the report.",
    "I have attached the spreadsheet you asked for.",
    "I attached the file.",
    "Please find attached the draft.",
    "See attached.",
    "Attached is the summary.",
    "The file is attached.",
    "Here's the file.",
    "Here is your report.",
    "I've prepared the document.",
    "I'll send you the file now.",
    "You can download it below.",
    "Fatto.\n\nTi ho allegato **relazione.docx** e lo zip.",
  ])("«%s» claims a delivery", (text) => {
    expect(koalaClaimsFileDelivery(text)).toBe(true);
  });

  it.each([
    "Non ho allegato niente, il file non c'è ancora.",
    "Non riesco ad allegare il file: è troppo grande.",
    "Vuoi che te lo mandi come PDF?",
    "Se vuoi te lo mando in PDF.",
    "Appena è pronto te lo mando.",
    "Né il PDF né lo zip sono in allegato.",
    "Posso allegarti il file quando è pronto.",
    "Ho letto il file che mi hai allegato.",
    "Nel documento che hai allegato ci sono tre errori.",
    "Grazie per l'allegato.",
    "Ho finito il riassunto: sono 5 righe, le trovi qui sopra.",
    "Ho preparato il terreno per la riunione di domani.",
    "I couldn't attach the file.",
    "The file is not attached yet.",
    "Would you like me to send you the file?",
    "I read the file you attached.",
    "Thanks for the attachment.",
    "```\necho 'ti ho allegato il file'\n```",
    "> Ti ho allegato il file\n\nQuesta è la frase di prima.",
    "",
  ])("«%s» does not", (text) => {
    expect(koalaClaimsFileDelivery(text)).toBe(false);
  });

  it("reads the file names a reply mentions", () => {
    expect(
      koalaNamedFiles("Ti ho allegato Relazione-Q3.pdf e sito.zip (vedi script.py e la v2.1)."),
    ).toEqual(["relazione-q3.pdf", "sito.zip"]);
    expect(koalaNamedFiles("Nessun file qui.")).toEqual([]);
  });
});
