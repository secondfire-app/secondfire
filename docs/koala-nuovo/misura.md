# Misura delle unioni

Il 7 dicembre 2026 la testa di `rakazo-ufficiale/main` era ancora `1fda55a9216116284f9c21cdce7f574ab9d10f46`. È la base del pilota. Sono disponibili **zero teste ufficiali successive**. La misura su aggiornamenti successivi resta da fare. La prova storica sotto usa tre basi precedenti.

| Confronto                                          | Commit nuovi dell’originale | File in conflitto | Cataloghi |                                Agganci | Altri |
| -------------------------------------------------- | --------------------------: | ----------------: | --------: | -------------------------------------: | ----: |
| Pilota e testa ufficiale del 7 dicembre, controllo |                           0 |                 0 |         0 |                                      0 |     0 |
| Aggiornamenti ufficiali dopo la base               |               0 disponibili |                 — |         — |                                      — |     — |
| Metodo del Koala di oggi, giri brevi dell’indagine |              Varia per giro |             26–70 |      0–16 | 1–6 nei 12 file campione dell’indagine |     — |

Il controllo con la base conferma che il ramo parte dalla storia voluta. Il pilota lascia 13 file originali modificati, sette dei quali contengono agganci al comportamento. Modifica zero cataloghi. Git conta sovrapposizioni di file e il collaudo verifica che i collegamenti funzionino ancora.

## Riproduzione

```sh
base=1fda55a9216116284f9c21cdce7f574ab9d10f46
pilota=koala-nuovo/pilota
git ls-remote rakazo-ufficiale refs/heads/main
git rev-list --count "$base"..rakazo-ufficiale/main
git log -3 --first-parent --format='%H' "$base"..rakazo-ufficiale/main
git diff --name-only --diff-filter=M "$base" "$pilota"
git merge-tree --write-tree --name-only --no-messages "$pilota" rakazo-ufficiale/main
```

Per ciascuna futura testa discendente da confrontare, passarne l’identificativo come secondo argomento di `merge-tree`. Il codice 0 indica assenza di conflitti e il codice 1 indica conflitti. Scartare la prima riga, che identifica l’albero prodotto. Dei percorsi unici rimanenti, contare prima i cataloghi `packages/i18n/locales/**/*.po`, poi i file nel registro degli agganci, poi gli eventuali altri. Verificare anche la prova con database nuovo dopo ogni unione.

Fonte del confronto storico: indagine del 7 dicembre, tabella «Cosa misurano i conflitti».


## Aggiornamenti simulati su tre basi storiche

Ho applicato il diff esatto `1fda55a92..9803dced7` su tre rami temporanei. Per ogni soglia ho scelto l’ultimo commit della prima parentela di `1fda55a92` prima delle 00:00 in ora di Roma. I conteggi nella tabella includono tutti i commit dell’intervallo. Sulla sola prima parentela sono 702, 1.099 e 2.309.

| Prima del  | Base storica |  Commit fino a `1fda55a92` |     Righe adattate |  File in conflitto |  `pnpm-lock.yaml` |   `package.json` |  Agganci nel codice | Altri |
| ---------- | ------------ | -------------------------: | -----------------: | -----------------: | ----------------: | ---------------: | ------------------: | ----: |
| 30/11/2026 | `f3fa7c2e4`  |                        706 |        7 (+6 / −1) |                  2 |                 1 |                0 |                   1 |     0 |
| 23/11/2026 | `c37b382a4`  |                      1.118 |      26 (+25 / −1) |                  4 |                 1 |                0 |                   3 |     0 |
| 15/11/2026 | `b7226f70a`  |                      2.345 |      49 (+44 / −5) |                  8 |                 1 |                0 |                   7 |     0 |

I tre aggiornamenti simulati hanno prodotto **2, 4 e 8 file in conflitto**, tutti sotto i **26–70** dei giri brevi osservati nel Koala di oggi. Le finestre storiche e le funzioni coperte sono diverse. La prova misura il piccolo pilota e lascia aperta la verifica di un aggiornamento reale dopo la base.

Le righe adattate sono la somma di aggiunte e rimozioni rispetto all’applicazione automatica, tenendo il lato storico nei blocchi in conflitto per stabilire il punto di partenza. Una sostituzione vale una rimozione e un’aggiunta. Gli adattamenti includono il riposizionamento manuale di righe rimaste identiche, prima di contare i conflitti dell’aggiornamento.

- **30 novembre.** Ho risolto l’aggancio agli strumenti e mantenuto le versioni storiche nel lockfile, aggiungendo le voci del pilota.
- **23 novembre.** Ho anche riposizionato il plugin Guida e il blocco dei lavori di monitoraggio nel codice dell’epoca. Ho portato nel lockfile le voci del pilota, senza anticipare le dipendenze di Exact.
- **15 novembre.** Ho riportato cinque agganci nei file che li ospitavano allora e montato la route dopo la definizione della sessione. Il motore storico precede il punto di aggancio delle revisioni di pagina. Il manifesto delle prove a processi separati ancora mancava. La configurazione dell’epoca già isolava la prova per l’uso di `vi.stubEnv`.
- **Tutte e tre le basi.** Il controllo della pausa dello spazio legge la colonna se presente. Su queste basi la colonna non esiste ancora. Il controllo conserva lo stesso comportamento anche quando la colonna viene aggiunta.

I conflitti di codice sono cumulativi in questi tre esempi. Sulla base del 30 novembre c’è `run-tools.ts`. Su quella del 23 novembre si aggiungono `vite.config.ts` e `run-routines.ts`. Su quella del 15 novembre si aggiungono `app.ts`, `model-credentials.ts`, `run-runtime.ts` e `pi-local-provider.ts`. Git segnala `run-tools.ts` col percorso storico `packages/adapters/src/run-tools.ts` come conflitto tra modifica e rimozione. In ogni giro c’è anche il lockfile.

### Comandi Git della prova storica

```sh
head=1fda55a92
pilota=9803dced7
snap=$(mktemp -d)
git diff --binary --full-index "$head" "$pilota" > "$snap/pilota.patch"
git clone --shared --no-checkout . "$snap/repo"
for giorno in 30 23 15; do
  base=$(git rev-list --first-parent -1 --before="2026-11-$giorno 00:00:00 +0100" "$head")
  git rev-list --count "$base..$head"
  git -C "$snap/repo" worktree add -b "retro-$giorno" "$snap/retro-$giorno" "$base"
  git -C "$snap/retro-$giorno" apply --3way --index "$snap/pilota.patch"
done
```

Per il 15 novembre ho ripetuto l’applicazione con `--exclude` sui sei percorsi assenti e riportato a mano gli agganci pertinenti. Dopo le risoluzioni ho usato `git add` e un commit per ramo. Ho confrontato ciascuna risoluzione con l’applicazione automatica tramite `git diff --no-index --numstat`. Infine ho eseguito `git merge-tree` con il ramo temporaneo come primo argomento, perché rappresenta il prodotto da aggiornare.

```sh
for giorno in 30 23 15; do
  git -C "$snap/retro-$giorno" merge-tree --write-tree --name-only --no-messages HEAD "$head"
done
```

Tutte e tre le unioni simulate sono uscite con codice 1. Ho scartato l’identificativo dell’albero e contato i percorsi distinti. La prova storica è stata condotta con Git, senza build o prove funzionali.
