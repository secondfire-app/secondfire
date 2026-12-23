import { expect, it } from "vitest";
import { guide } from "./guide.js";

const text = guide.map((chapter) => chapter[2]).join("\n");
const memory = guide.find((chapter) => chapter[0] === "memoria");

it("explains bot notes without Arkbrain and the Memory page with it", () => {
  expect(memory?.[1]).toBe("Memoria");
  expect(memory?.[2]).toContain("Impostazioni → Memoria");
  expect(memory?.[2]).toContain("Senza Arkbrain");
  expect(memory?.[2]).toContain("Con Arkbrain collegato");
  expect(memory?.[2]).toContain("fogli, ricerca e regole");
  expect(memory?.[2]).toContain("non legge né scrive la memoria");
});

it("does not use the internal word pilota", () => {
  expect(text.toLowerCase()).not.toContain("pilota");
  expect(text).not.toContain("KOALA_PILOT");
  expect(text.toLowerCase()).not.toContain("preset");
});

it("explains calls, voice notes, tool search, page routines and memory archives", () => {
  expect(text).toContain("**Avvia chat vocale** avvia una chiamata");
  expect(text).toContain("la sua voce si ferma");
  expect(text).toContain("## Indica e chiedi");
  expect(text).toContain("Agente a cui chiedere");
  expect(text).toContain("Modifica avatar");
  expect(text).toContain("computer Linux temporaneo");
  expect(text).toContain("Un ospite non lo usa mai");
  expect(text).toContain("restano bloccati");
  expect(text).toContain("Cambia server");
  expect(text).toContain("Apri server in una nuova finestra");
  expect(text).toContain("Impostazioni → Messaggistica");
  expect(text).toContain("non va a un servizio esterno");
  expect(text).toContain("elenco pubblico online");
  expect(text).toContain("spenta finché l’installazione non la accende");
  expect(text).toContain("mostra sempre una conferma");
  expect(text).toContain("Impostazioni → Generale → Privacy della memoria");
  expect(text).toContain("gli viene rifiutato");
  expect(text).not.toMatch(/rakazo|originale/i);
});

it("explains who can use an agent and who can change it", () => {
  expect(text).toContain("## Chi può usare un agente");
  expect(text).toContain("Chi può usarlo");
  expect(text).toContain("Tutti nello spazio");
  expect(text).toContain("Persone selezionate");
  expect(text).toContain("Può modificare");
  expect(text).toContain("Può usare");
  expect(text).toContain("Condividi");
  expect(text).toContain("Aggiungi persona");
  expect(text).toContain("Proprietario");
  expect(text).toContain("Privata per membro");
  expect(text).toContain("Ogni membro ha la propria chat.");
  expect(text).toContain("Membri dell’organizzazione");
  expect(text).toContain("Aggiungi allo spazio");
  expect(text).toContain("Un ospite non la vede");
  expect(text).not.toContain("Sul telefono non c’è **Condividi**.");
});

it("explains configured agent and routine models within company grants", () => {
  expect(text).toContain("## Modelli degli agenti e delle routine");
  expect(text).toContain("Modelli dei bot");
  expect(text).toContain("Altri modelli");
  expect(text).toContain("Consenti collegamenti a modelli personali");
  expect(text).toContain("Impostazioni → Organizzazione → Criteri");
  expect(text).toContain("Nuovo tentativo di richiesta al modello…");
  expect(text).toContain("modello di riserva");
  expect(text).toContain("Segue il modello principale");
  expect(text).toContain("Segui il modello principale");
  expect(text).toContain("Segue l’agente");
  expect(text).toContain("Segui l’agente");
  expect(text).toContain("Fissato da questo spazio");
  expect(text).toContain("Abbonamenti e chiavi personali");
  expect(text).toContain("Ragionamento");
  expect(text).toContain("Un ospite non cambia questi modelli");
});

it("explains app connection cards and a local program in the model list", () => {
  expect(text).toContain("## Collegare un’app dalla chat");
  expect(text).toContain("ID client");
  expect(text).toContain("URI di reindirizzamento");
  expect(text).toContain("Segreto client (facoltativo)");
  expect(text).toContain("Salva e accedi");
  expect(text).toContain("Riconnetti");
  expect(text).toContain("un solo account");
  expect(text).toContain("**Salta** e **Ho finito**");
  expect(text).not.toContain("Send feedback");
  expect(text).not.toMatch(/\bCLI\b|OAuth/);
});

it("explains new bot computers, guest skills and reserved chats", () => {
  expect(text).toContain("Impostazioni → Computer");
  expect(text).toContain("computer di squadra");
  expect(text).toContain("Proprio computer");
  expect(text).toContain("Competenze");
  expect(text).toContain("Nuova skill");
  expect(text).toContain("Modelli di bot");
  expect(text).toContain("Aggiornamento della chat");
  expect(text).toContain("Al lavoro");
  expect(text).toContain("Esci dallo spazio");
  expect(text).toContain("gli appunti non si salvano");
  expect(text).toContain("densità doppia");
  expect(text).toContain("Solo anteprima");
  expect(text).toContain("Prendi il controllo");
  expect(text).toContain("icone sono raccolte al centro");
  expect(text).toContain("Aggiungi automaticamente i membri dell’organizzazione");
  expect(text).toContain("Consenti nuovi ospiti");
  expect(text).toContain("contrassegno **Ospite**");
});
