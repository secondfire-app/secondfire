# Prova di «Scorri giù» e Stop

La prova misura se si capisce l’azione proposta, se Stop la annulla e se si riesce a passare al controllo manuale. Non misura comprensione del linguaggio, precisione di un modello o latenza di un computer remoto. Il comando è fisso. Non parte alcuna esecuzione. Il campo LUNA7 vive solo nella pagina fittizia, senza script della fixture, modulo di invio o salvataggio.

## Preparare il laboratorio

Usare un ambiente isolato con le dipendenze del repository e Prisma già pronti, Node compatibile con `package.json`, pnpm 12.18.0 e PostgreSQL usa e getta. Niente credenziali reali o file `.env`. Bloccare l’uscita su Internet anche per i servizi di avvio, come il catalogo dei plugin. Non servono un modello, un worker separato, Docker o una nuova app iPhone.

1. Dalla radice del progetto, seguire [Local trial database](LOCAL-DATABASE.md) dal comando `pilot_dir=$(mktemp …)` fino a `corepack pnpm db:migrate` incluso. Tenere PostgreSQL acceso. Usare la stessa shell Bash e il suo `DATABASE_URL` con ruolo `pilot_app`.
2. Per il browser del laboratorio lasciare `LAB_ORIGIN` vuoto. Per Safari iPhone impostare prima `export LAB_ORIGIN=https://lab.example.test`, sostituendo l’esempio con l’origine HTTPS privata del laboratorio, senza percorso. Il telefono deve già raggiungerla e fidarsi del suo certificato. Il proxy privato deve inoltrare tutti i percorsi, inclusi `/api`, `/rpc`, `/novnc/` e gli upgrade WebSocket, a `http://127.0.0.1:5187` sullo stesso host, mantenendo `Host`. Tenere Vite, API e database su loopback. Non pubblicare il server di sviluppo.
3. Nella stessa shell, usare solo la banca dati appena preparata. Scegliere una password di prova di almeno 16 caratteri al prompt.

```bash
export NODE_ENV=development RAKAZO_ENV_FILE=none SECONDFIRE_PILOT=1 SECONDFIRE_COMPUTER_LAB=1
export SANDBOX_PROVIDER=fake AGENT_RUNTIME=scripted WAKEUP_DRIVER=memory USER_DEVICES_ENABLED=false
export ANALYTICS_PROVIDER=none RAKAZO_LIVE_MODEL_CATALOG=off INTEGRATIONS_CATALOG_URL=off
export SIGNUPS_ENABLED=false VITE_DEFAULT_UI_LOCALE=it
export DATA_DIR="${pilot_dir:?}/lab-data" RAKAZO_THEME="$PWD/apps/secondfire/theme.json"
export API_HOST=127.0.0.1 API_PORT=3167 API_URL=http://127.0.0.1:3167
export API_PROXY_TARGET="$API_URL" RAKAZO_DEV_HOST=127.0.0.1 WEB_PORT=5187
export WEB_ORIGIN="${LAB_ORIGIN:-http://127.0.0.1:5187}"
export BETTER_AUTH_URL="$WEB_ORIGIN" RAKAZO_WEB_URL="$WEB_ORIGIN"
export RAKAZO_HOST="$(node -p 'new URL(process.env.WEB_ORIGIN).hostname')"
export BETTER_AUTH_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export SCREEN_PROXY_SECRET="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
export ENCRYPTION_KEY="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
read -rs -p "Password di prova: " lab_password
printf '\n'
if [[ "$DATABASE_URL" == postgresql://pilot_app:*@127.0.0.1:*/secondfire_pilot ]] && \
  OWNER_EMAIL=lab@example.test OWNER_PASSWORD="$lab_password" \
  pnpm --filter @secondfire/api exec tsx src/cli/bootstrap-owner.ts
then
  unset lab_password
  pnpm --parallel --filter @secondfire/api --filter @secondfire/web run dev
else
  unset lab_password
  printf 'Controllare il database di prova e il bootstrap.\n' >&2
fi
```

Dopo `Account verified`, attendere che entrambi i servizi siano pronti. Se il bootstrap fallisce, fermarsi e verificare il database di prova. Per disattivare la funzione riavviare con `SECONDFIRE_COMPUTER_LAB=0`. La pagina fittizia originale torna invariata. Alla fine fermare i due processi con Ctrl+C e il database con `pg_ctl -D "$pilot_dir/db" -w stop`.

## Safari iPhone e confronto

Aprire in una scheda privata di Safari l’origine HTTPS scelta sopra. Sul browser locale si può usare `http://127.0.0.1:5187` se è l’origine configurata. Non aprire direttamente l’URL del frame. Senza sessione deve apparire **Accedi a Secondfire**.

1. Accedere come `lab@example.test`. In **Personal** aprire **Chief** o un bot di prova inattivo. Toccare il nome in alto. Nella sezione **Computer** toccare **Riattiva** se il computer è sospeso. Se è già acceso toccare la miniatura. Attendere **Solo anteprima**, **Comando di prova** e **Codice a pagina 2**. Non scrivere nella chat e non avviare un insegnamento.
2. **A · Controllo esistente.** Toccare **Prendi il controllo**. Attendere **Restituisci il controllo**. Scorrere manualmente verso il basso nel computer fittizio fino a pagina 2. Ricopiare `LUNA7` nel campo. **Codice corretto** appare senza premere Invio. Toccare **Restituisci il controllo**. Si torna a pagina 1 senza campo. Chiudere e riaprire il computer.
3. **B · Anteprima e Stop.** Toccare **Scorri giù**. Devono apparire **Azione proposta**, **Scorri giù di una schermata** e **Stop**. La pagina resta la prima, senza campo e senza tastiera. Toccare **Stop**. Attendere **Proposta annullata** e almeno 10 secondi. Anche trascinando sull’anteprima si deve restare alla prima pagina. Il tocco può evidenziare **Prendi il controllo**. Ripetere ora il passaggio manuale di A. Nessuno scorrimento deve partire da solo.
4. Ripetere A e B sullo stesso bot, con identico orientamento e connessione. Annotare per ogni prova se si vede la pagina 2 prima della presa di controllo, se dopo Stop ricompare la proposta, e il tempo da **Prendi il controllo** a **Codice corretto**. I primi due esiti attesi sono sempre «no». Verificare anche la chiusura con proposta visibile, la riapertura e il cambio di bot. Ogni nuova anteprima parte senza proposta.

Se si usa l’ispettore di rete, contare solo le richieste pertinenti, senza salvare URL di sessione o cookie. Prima della presa manuale attendersi zero `computer.takeover`, zero `computer.input` e zero `threads.send`. La lettura dello schermo e gli heartbeat sono normali. Solo il tocco su **Prendi il controllo** richiede il lease. Anche con il controllo, il campo locale non emette `computer.input` o messaggi.

## Controlli mirati

Con le dipendenze già presenti, dalla radice e senza esportare la modalità laboratorio per gli altri test, eseguire

```bash
SECONDFIRE_COMPUTER_LAB=0 pnpm exec vitest run \
  apps/api/src/computers/secondfire-command-lab.test.ts \
  apps/api/src/computers/screen-proxy.test.ts \
  packages/adapters/src/providers/computer/fake/fake-screen.test.ts \
  apps/web/src/pages/shell/computers/computer-overlay.test.tsx
```

La prova del visualizzatore osserva il frame, `postMessage`, `fetch`, la presa di controllo e lo Stop del bot, anche dopo 60 secondi simulati. La prova API apre l’URL sigillato del provider fittizio e controlla che la sola query del browser non abiliti il campo. La suite del proxy copre la revoca del lease.

Per una verifica ridotta con il solo Node, senza dipendenze del progetto, eseguire

```bash
node --input-type=module -e '
import assert from "node:assert/strict";
import { commandPreview } from "./packages/chat-ui/src/secondfire-command-preview-entry.ts";
import { commandLabScreen } from "./packages/adapters/src/providers/computer/fake/secondfire-command-lab.ts";
let calls = 0;
globalThis.fetch = globalThis.postMessage = () => { calls++; };
const view = () => commandLabScreen(new URLSearchParams("view_only=true&manual=1"));
const before = view();
const proposed = commandPreview("ready", "propose");
assert.equal(proposed, "proposed");
assert.equal(calls, 0);
const stopped = commandPreview(proposed, "stop");
assert.equal(stopped, "stopped");
assert.equal(await Promise.resolve().then(() => commandPreview(stopped, "propose")), "stopped");
assert.equal(calls, 0);
assert.equal(view(), before);
assert.doesNotMatch(before, /<input|LUNA7|<script/);
assert.match(commandLabScreen(new URLSearchParams("view_only=false&manual=1")), /pattern="LUNA7"/);
console.log("OK");
'
```

Questo controllo copre le transizioni e il contenuto della fixture. La prova autenticata, i tocchi e la resa visiva richiedono il laboratorio.
