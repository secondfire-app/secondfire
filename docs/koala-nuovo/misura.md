# Misura delle unioni

Il 7 dicembre 2026 la testa di `rakazo-ufficiale/main` era ancora `1fda55a9216116284f9c21cdce7f574ab9d10f46`. È la base del pilota. Sono disponibili **zero teste ufficiali successive**. Manca quindi una misura dei conflitti per aggiornamento.

| Confronto                                          | Commit nuovi dell’originale | File in conflitto | Cataloghi |                                Agganci | Altri |
| -------------------------------------------------- | --------------------------: | ----------------: | --------: | -------------------------------------: | ----: |
| Pilota e testa ufficiale del 7 dicembre, controllo |                           0 |                 0 |         0 |                                      0 |     0 |
| Aggiornamenti ufficiali dopo la base               |               0 disponibili |                 — |         — |                                      — |     — |
| Metodo del Koala di oggi, giri brevi dell’indagine |              Varia per giro |             26–70 |      0–16 | 1–6 nei 12 file campione dell’indagine |     — |

Il controllo con la base conferma che il ramo parte dalla storia voluta. Il confronto con 26–70 resta in sospeso fino al primo aggiornamento successivo. Il pilota lascia 13 file originali modificati, sette dei quali contengono agganci al comportamento. Modifica zero cataloghi. Git conta sovrapposizioni di file e il collaudo verifica che i collegamenti funzionino ancora.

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
