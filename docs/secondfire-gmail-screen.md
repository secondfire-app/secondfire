# Gmail safety screening with Google Cloud Model Armor

Secondfire can screen outgoing arguments (`sanitizeUserPrompt`), incoming results (`sanitizeModelResponse`), and thrown Gmail server errors for the official Gmail MCP origin (`https://gmailmcp.googleapis.com`, including trailing dot) using a regional Google Cloud Model Armor template before any email content reaches the model, history, recovery cache, or memory.

Without configuration, Gmail MCP behavior stays unchanged. With a partial or invalid configuration, both API and worker fail at startup without printing secrets.

## 1. Create the Model Armor template

1. In Google Cloud, enable the Model Armor API in the project that owns the filter.
2. Create a regional Model Armor template in your chosen region (for example `europe-west4`, `europe-west1`, `europe-west3`, `europe-west9`, or `europe-southwest1`).
3. Enable at least:
   - Prompt injection and jailbreak detection (`pi_and_jailbreak`), with multilingual detection enabled.
   - Malicious URI detection (`malicious_uris`), recommended alongside prompt injection protection.
4. **Keep Model Armor content logging disabled.** Do not turn on Cloud Logging payload logging for Model Armor, because it records full message contents in cloud logs.
5. Note the full regional template resource name:
   `projects/<project-id>/locations/<location>/templates/<template-id>`

Secondfire derives the HTTPS endpoint strictly from the template's `<location>` as `https://modelarmor.<location>.rep.googleapis.com/v1/<template>:<method>`. Arbitrary hostnames or URLs are never accepted.

## 2. Create a minimal service account and prepare the key file

1. Create a dedicated service account for Model Armor screening only.
2. Grant only the minimal invocation role: **`roles/modelarmor.user`** (Model Armor User). Do not grant project editor, admin, or Gmail roles.
3. Generate a JSON key for that service account and place it outside the repository (for example `/etc/secondfire/model-armor-sa.json`).
4. Set the file owner and permissions so the container user can read it while other host users cannot. In the repository's Compose image (`infra/compose/Dockerfile`), both `api` and `worker` run as **`USER node` (UID `1000`, GID `1000`)**:

```sh
sudo install -d -m 0750 -o 1000 -g 1000 /etc/secondfire
sudo chown 1000:1000 /etc/secondfire/model-armor-sa.json
sudo chmod 0400 /etc/secondfire/model-armor-sa.json
```

If you prefer the file to stay owned by `root`, grant read-only group access to GID `1000` instead (`sudo chown root:1000 /etc/secondfire/model-armor-sa.json && sudo chmod 0440 /etc/secondfire/model-armor-sa.json`).

- **World-accessible files are rejected at startup:** if any `other` permission bit is set (such as `0444` or `0644`), Secondfire refuses to start with a clear error and prints no secrets.
- **Root-only `0600` files cannot be read by containers:** if the key is owned by `root:root` with mode `0600`, `api` and `worker` (running as UID `1000`) fail at startup with a permission error.
- **Docker Compose `secrets:` and Kubernetes `Secret` defaults are rejected:** Docker Compose `secrets:` default to mode `0444`, and Kubernetes `Secret` volumes default to `defaultMode: 0644`. Both are world-readable and will be rejected at startup unless restricted as shown below.

For local (non-container) runs, set ownership to the OS user running `api` and `worker` with `chmod 0400` or `0600`.

## 3. Mount the key read-only and configure the installation

### Option A: Read-only host bind mount in Docker Compose

Mount the key file read-only (`:ro`) into **both** `api` and `worker` containers using a Compose override file (for example `docker-compose.gmail-screen.yml`):

```yaml
services:
  api:
    volumes:
      - /etc/secondfire/model-armor-sa.json:/run/secrets/model-armor-sa.json:ro
  worker:
    volumes:
      - /etc/secondfire/model-armor-sa.json:/run/secrets/model-armor-sa.json:ro
```

### Option B: Docker Compose `secrets:`

Explicitly set `uid`, `gid`, and `mode: 0400` (overriding Compose's default `0444`) on **both** `api` and `worker`:

```yaml
secrets:
  model_armor_sa:
    file: /etc/secondfire/model-armor-sa.json

services:
  api:
    secrets:
      - source: model_armor_sa
        target: /run/secrets/model-armor-sa.json
        uid: "1000"
        gid: "1000"
        mode: 0400
  worker:
    secrets:
      - source: model_armor_sa
        target: /run/secrets/model-armor-sa.json
        uid: "1000"
        gid: "1000"
        mode: 0400
```

### Option C: Kubernetes `Secret` volume

Set `defaultMode: 0400` (or `0440` with `fsGroup: 1000`) instead of Kubernetes's default `0644`, and run the pod with UID/GID `1000`:

```yaml
spec:
  securityContext:
    runAsUser: 1000
    runAsGroup: 1000
    fsGroup: 1000
  volumes:
    - name: model-armor-sa
      secret:
        secretName: secondfire-model-armor-sa
        defaultMode: 0400
```

### Environment variables

Set both environment variables on the API and worker processes:

```env
SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE=projects/<project-id>/locations/<location>/templates/<template-id>
SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE=/run/secrets/model-armor-sa.json
```

When configured, Secondfire authenticates to `https://oauth2.googleapis.com/token` with an RS256 JWT signed by the service account key using Node's built-in `node:crypto` module (no external Google auth dependency).

## 4. Behavior, limits, and costs

- **Fail-closed:** If Model Armor is unreachable, times out, returns HTTP 401/403/429/5xx, skips any filter (`EXECUTION_SKIPPED`), returns a partial/failed invocation, omits `pi_and_jailbreak`, or returns an unrecognized status, Secondfire withholds the content and never passes it to the model. Thrown Gmail server errors are also screened fail-closed so unscreened server error text cannot reach the model.
- **Non-text content stripped; text and resource blocks screened in full:** When screening is active, non-text MCP parts (`image`, `audio`, binary `resource` blobs, `resource_link`) and unreadable binary Base64 payloads are removed from both the screening input and the returned result, with a neutral localized notice containing no filenames or email text. Kept `text` blocks and text `resource` blocks (`resource.text` without `blob`) are screened in full, including `uri`, `mimeType`, `_meta`, `annotations`, field names, and any extra fields that reach the model.
- **Per-message removal with group splitting:** In searches, threads, and event batches with multiple unambiguous messages, Secondfire isolates individual **suspicious, oversized (`too_large`), or unscreenable (`> 5,000` HTML attributes or decode-cap exceeded)** messages via binary-search group splitting (handling 50+ results within the call cap). Those messages are removed with a localized notice while derived outer fields such as `snippet` are dropped, keeping only safe outer metadata (`id`, `threadId`, `historyId`, counts, page tokens). If unattributable text exists outside the message list, or if the remaining set fails the mandatory combined re-screen, the whole result is blocked.
- **Chunking, deduplication, and linear decoding:** Model Armor skips checks above 65,536 tokens and does not decode obfuscated text. Secondfire runs all pre-decoders in strictly linear time:
  - Normalizes Unicode tags, invisible characters, variation selectors, and NFKC in place without multiplying document size, deduplicates identical strings, screens field names that reach the model, and strips unreadable binary Base64 from both count and output.
  - Scans HTML comments, hidden markup, entities, and quoted/unquoted attributes linearly with a hard cap of 5,000 extracted attributes per HTML string (failing closed above the cap with "could not be checked").
  - Decodes URL percent-encoding (`%XX`) and quoted-printable (soft line breaks, `=XX`, and single `=20`/`=09` whitespace escapes, without false triggers on bare `http(s)://` URLs ending in numeric query parameters) in full on short text (`<= 4,000` chars), per line on long multi-line emails, and via merged ±256-character context windows on long single lines (`> 4,000` chars) that stop at `'` and `"` only inside HTML tags (`<...>`).
  - Decodes Base64 across `data:...;base64,`, standard, URL-safe, MIME-wrapped, multiline, space-separated, and short (`< 256`-char) Latin-1/UTF-16 payloads, linearly splitting runs on internal `=` and `/` separators (including preserving Base64 payloads that contain `/` after URL path prefixes, alongside `:`, `,`, `&`, `#`, `;` separators).
  - Iterates decoders until fixed point (up to 6 passes; text still changing at the cap fails closed with "could not be checked", not "suspicious").
  - Splits the screened document into overlapping chunks of up to 40,000 characters (and at most 48,000 UTF-8 bytes, staying safely under 65,536 tokens even under worst-case byte tokenization) with 2,000-character overlap, up to 28 chunks, 1,000,000 total characters (matching the MCP payload limit; accommodates 3 realistic 150 KB HTML newsletters in ~21 calls / ~$0.02), 4 concurrent calls, and 64 total calls. Payloads above the total limit fail closed with a distinct "too large" message without asking the person to retry.
- **Writes and unlisted tools:** Outgoing arguments are screened before calling Gmail without altering confirmed send arguments. If screening fails on the response after Gmail answered `send_message`, a draft tool, or a known write tool, Secondfire never retries and instructs the person to check Gmail. Unlisted Gmail tools use a distinct cautious refusal that never repeats automatically and does not treat the tool as a message write.
- **Unattended external-email confirmation:** When Google requests confirmation (`elicitation`) during a scheduled or unattended run where no person can answer, Secondfire declines without auto-approving and explains to ask the bot from chat rather than pointing to a non-existent approval card.
- **Pricing (Google Cloud Model Armor):** The first **2 million tokens per month are free**, then **$0.10 USD per million tokens** beyond the free allowance. Token counts include screened requests, responses, overlapping chunks, and decoded views, and exclude LLM, hosting, and logging costs.
- **Known limits and residual risks:**
  - Screening covers only the official Gmail MCP origin (`https://gmailmcp.googleapis.com`). Other mail connectors, already-approved third-party connectors, remote images loaded automatically in the reader, and non-Gmail tools are outside this filter.
  - Base64 glued directly to surrounding alphanumeric text without a separator (for example `prefix<base64>` without whitespace or punctuation such as `=`, `:`, `,`, `&`, `/`, `#`, `;`) is not split out automatically.
  - Very large newsletters with double-wrapped Outlook Safe Links (repeated nested URL-encoded tracking links) can exceed the 1,000,000-character safety cap after URL decoding and fail closed as too large to check.
  - The local pre-decoder intentionally does not decode hex-encoded text, ROT13, single letters separated by spaces, or Cyrillic/homoglyph lookalike substitutions (relying on Model Armor directly for those cases, where an LLM would otherwise need explicit decoding instructions to act on them).
