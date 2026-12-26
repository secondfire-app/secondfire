# Gmail safety screening with Google Cloud Model Armor

Secondfire can screen outgoing arguments (`sanitizeUserPrompt`), incoming results (`sanitizeModelResponse`), and thrown Gmail server errors for the official Gmail MCP origin (`https://gmailmcp.googleapis.com`, including trailing dot) using a regional Google Cloud Model Armor template before any email content reaches the model, history, recovery cache, or memory.

Without configuration, Gmail MCP behavior stays unchanged. With a partial or invalid configuration, both API and worker fail at startup without printing secrets.

### Routine events

With screening enabled, the filter checks every routine event whose app or event name starts with `google` or `gmail`, ignoring case. This includes Gmail, Calendar, Drive and new events from Composio and Pipedream. Clean events can start routines. Screening more events can increase costs. Without screening configuration these events pass through unchanged.

A blocked, oversized or unreadable event starts nothing. Look for `secondfire.gmail_screen.blocked`, `too_large` or `unscreenable` with the fixed tool label `google_app_trigger`. If the filter is unavailable, `secondfire.gmail_screen.event_deferred` records the delay. The webhook returns 503 before advancing the cursor, so the sender can retry. These warnings omit the event name and content.

**Outlook and other mailboxes are outside this Gmail filter**, including when accessed through Composio or Pipedream. Leave their events disconnected if every incoming email must be screened.

## 1. Create the Model Armor template

1. In Google Cloud, enable the Model Armor API (`modelarmor.googleapis.com`) in the project that owns the filter.
2. Create a regional Model Armor template in your chosen region (for example `europe-west4`, `europe-west1`, `europe-west3`, `europe-west9`, or `europe-southwest1`).
3. Enable at least:
   - Prompt injection and jailbreak detection (`pi_and_jailbreak`), with multilingual detection enabled.
   - Malicious URI detection (`malicious_uris`), recommended alongside prompt injection protection.
4. **Leave the template filter version on `Stable` (`FILTER_VERSION_ALIAS_STABLE`)** rather than pinning a numbered version such as `v3`. Google transitions `Stable` templates automatically to newer filter releases (such as `v4`) without service interruption.
5. **Keep Model Armor content logging disabled.** Do not turn on Cloud Logging payload logging for Model Armor, because it records full message contents in cloud logs.
6. Note the full regional template resource name:
   `projects/<project-id>/locations/<location>/templates/<template-id>`

Secondfire derives the HTTPS endpoint strictly from the template's `<location>` as `https://modelarmor.<location>.rep.googleapis.com/v1/<template>:<method>`. Arbitrary hostnames or URLs are never accepted.

## 2. Configure Google Cloud authentication

Secondfire supports two authentication formats through the same `SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE` variable:

1. **Workload Identity Federation with your own keypair (recommended, no Google service account key):** works even when Google Cloud organization policies prohibit creating service account keys (`iam.disableServiceAccountKeyCreation`).
2. **Google service account JSON key (alternative):** supported for installations where organization policies allow service account keys.

In both modes, create a dedicated service account and grant it **only** the minimal invocation role **`roles/modelarmor.user`** (Model Armor User). Do not grant project editor, admin, or Gmail roles.

### Option 1 (recommended): Workload Identity Federation (keyless on Google)

Secondfire signs a short-lived (5-minute, `iat` backdated 30 s for clock skew) RS256 or ES256 JWT with your own private key, exchanges it at the hardcoded endpoint `https://sts.googleapis.com/v1/token` (with scope `https://www.googleapis.com/auth/cloud-platform` as documented by Google for Workload Identity Federation token exchange followed by impersonation, redirects rejected), and calls the hardcoded endpoint `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/<service-account-email>:generateAccessToken` (with scope `https://www.googleapis.com/auth/cloud-platform`, the narrowest OAuth scope accepted by Model Armor, redirects rejected). The resulting 1-hour access token is cached in memory (never used past its expiration) and refreshed automatically (with one retry on HTTP 401).

#### A. Initial creation

1. In Google Cloud, enable `sts.googleapis.com` and `iamcredentials.googleapis.com` in the project that owns the filter.
2. Create a Workload Identity Pool (requires project-level `roles/iam.workloadIdentityPoolAdmin`, no organization admin role needed):

```sh
gcloud iam workload-identity-pools create secondfire-gmail-screen \
  --project=<PROJECT_ID> \
  --location=global \
  --display-name="Secondfire Gmail screen"
```

3. Generate a keypair locally with the built-in helper. The private credentials file is written with mode `0600`; **only the public JWKS** is written to `--jwks-out` and printed to stdout:

```sh
node scripts/secondfire-gmail-screen-keygen.mjs \
  --credentials-out /etc/secondfire/model-armor-wif.json \
  --jwks-out /tmp/secondfire-gmail-screen-jwks.json \
  --audience "//iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/secondfire-gmail-screen/providers/secondfire-oidc" \
  --issuer "https://secondfire.example.test/gmail-screen" \
  --subject "secondfire-gmail-screen" \
  --service-account "gmail-screen@<PROJECT_ID>.iam.gserviceaccount.com"
```

4. Create the OIDC provider in Google Cloud uploading **only** the public JWKS file (`--jwk-json-path`; Google accepts up to 8 public keys):

```sh
gcloud iam workload-identity-pools providers create-oidc secondfire-oidc \
  --project=<PROJECT_ID> \
  --location=global \
  --workload-identity-pool=secondfire-gmail-screen \
  --issuer-uri="https://secondfire.example.test/gmail-screen" \
  --attribute-mapping="google.subject=assertion.sub" \
  --jwk-json-path=/tmp/secondfire-gmail-screen-jwks.json
```

   *(Google's default allowed audience for the provider is `https://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/secondfire-gmail-screen/providers/secondfire-oidc`, which matches the `aud` claim Secondfire signs automatically.)*

5. Allow only this federated subject to impersonate the Model Armor service account (`roles/iam.workloadIdentityUser`):

```sh
gcloud iam service-accounts add-iam-policy-binding \
  gmail-screen@<PROJECT_ID>.iam.gserviceaccount.com \
  --project=<PROJECT_ID> \
  --role="roles/iam.workloadIdentityUser" \
  --member="principal://iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/secondfire-gmail-screen/subject/secondfire-gmail-screen"
```

The closed credentials file format accepted by Secondfire allows only these exact fields (any unknown field is rejected at startup):
`type` (`"secondfire_workload_identity"`), `audience`, `issuer`, `subject`, `serviceAccountEmail`, `keyId`, and `privateKey`.

#### B. Zero-downtime key rotation

1. Generate a new keypair and merge its public key into the existing JWKS (keeping both old and new public keys active, within Google's 8-key limit):

```sh
node scripts/secondfire-gmail-screen-keygen.mjs \
  --credentials-out /etc/secondfire/model-armor-wif.next.json \
  --jwks-out /tmp/secondfire-gmail-screen-jwks.next.json \
  --merge-jwks /tmp/secondfire-gmail-screen-jwks.json \
  --audience "//iam.googleapis.com/projects/<PROJECT_NUMBER>/locations/global/workloadIdentityPools/secondfire-gmail-screen/providers/secondfire-oidc" \
  --issuer "https://secondfire.example.test/gmail-screen" \
  --subject "secondfire-gmail-screen" \
  --service-account "gmail-screen@<PROJECT_ID>.iam.gserviceaccount.com"
```

2. Upload the combined JWKS to Google Cloud:

```sh
gcloud iam workload-identity-pools providers update-oidc secondfire-oidc \
  --project=<PROJECT_ID> \
  --location=global \
  --workload-identity-pool=secondfire-gmail-screen \
  --jwk-json-path=/tmp/secondfire-gmail-screen-jwks.next.json
```

3. Replace `/etc/secondfire/model-armor-wif.json` with `/etc/secondfire/model-armor-wif.next.json` (preserving owner `1000:1000` and mode `0400`), then restart `api` and `worker`.
4. Once both processes are using the new `kid`, remove the old public key from the JWKS JSON and re-run `update-oidc --jwk-json-path`.

#### C. Key revocation

- **Revoke a single key:** remove that `kid` from the JWKS JSON and run `gcloud iam workload-identity-pools providers update-oidc ... --jwk-json-path=<updated-jwks.json>`. New JWT exchanges signed by the removed key fail immediately.
- **Revoke all access immediately:** delete or disable the OIDC provider (`gcloud iam workload-identity-pools providers delete secondfire-oidc ...`) or remove the `roles/iam.workloadIdentityUser` binding on the service account. Existing cached access tokens expire within at most 1 hour.

### Option 2 (alternative): Google service account JSON key

If your organization permits service account keys, generate a JSON key for the `roles/modelarmor.user` service account and place it outside the repository (for example `/etc/secondfire/model-armor-sa.json`). Secondfire signs an RS256 JWT directly against `https://oauth2.googleapis.com/token` using Node's built-in `node:crypto` module (no external Google auth dependency).

### File owner and permissions (required for both options)

Set ownership and permissions so the container user can read the credentials file while other host users cannot. In the repository's Compose image (`infra/compose/Dockerfile`), both `api` and `worker` run as **`USER node` (UID `1000`, GID `1000`)**:

```sh
sudo install -d -m 0750 -o 1000 -g 1000 /etc/secondfire
sudo chown 1000:1000 /etc/secondfire/model-armor-wif.json
sudo chmod 0400 /etc/secondfire/model-armor-wif.json
```

If you prefer the file to stay owned by `root`, grant read-only group access to GID `1000` instead (`sudo chown root:1000 /etc/secondfire/model-armor-wif.json && sudo chmod 0440 /etc/secondfire/model-armor-wif.json`).

- **World-accessible files are rejected at startup:** if any `other` permission bit is set (such as `0444` or `0644`), Secondfire refuses to start with a clear error and prints no secrets.
- **Root-only `0600` files cannot be read by containers:** if the file is owned by `root:root` with mode `0600`, `api` and `worker` (running as UID `1000`) fail at startup with a permission error.
- **Docker Compose `secrets:` and Kubernetes `Secret` defaults are rejected:** Docker Compose `secrets:` default to mode `0444`, and Kubernetes `Secret` volumes default to `defaultMode: 0644`. Both are world-readable and will be rejected at startup unless restricted as shown below.

For local (non-container) runs, set ownership to the OS user running `api` and `worker` with `chmod 0400` or `0600`.

## 3. Mount the credentials file read-only and configure the installation

### Option A: Read-only host bind mount in Docker Compose

Mount the credentials file read-only (`:ro`) into **both** `api` and `worker` containers using a Compose override file (for example `docker-compose.gmail-screen.yml`):

```yaml
services:
  api:
    volumes:
      - /etc/secondfire/model-armor-wif.json:/run/secrets/model-armor-credentials.json:ro
  worker:
    volumes:
      - /etc/secondfire/model-armor-wif.json:/run/secrets/model-armor-credentials.json:ro
```

### Option B: Docker Compose `secrets:`

Explicitly set `uid`, `gid`, and `mode: 0400` (overriding Compose's default `0444`) on **both** `api` and `worker`:

```yaml
secrets:
  model_armor_creds:
    file: /etc/secondfire/model-armor-wif.json

services:
  api:
    secrets:
      - source: model_armor_creds
        target: /run/secrets/model-armor-credentials.json
        uid: "1000"
        gid: "1000"
        mode: 0400
  worker:
    secrets:
      - source: model_armor_creds
        target: /run/secrets/model-armor-credentials.json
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
    - name: model-armor-creds
      secret:
        secretName: secondfire-model-armor-creds
        defaultMode: 0400
```

### Environment variables

Set both environment variables on the API and worker processes:

```env
SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE=projects/<project-id>/locations/<location>/templates/<template-id>
SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE=/run/secrets/model-armor-credentials.json
```

## 4. Behavior, limits, and costs

- **Fail-closed and 90-second total deadline:** If Model Armor is unreachable, times out, exceeds the 90-second total screening deadline (aborting any in-flight calls), returns HTTP 401/403/429/5xx, skips any filter (`EXECUTION_SKIPPED`), returns a partial/failed invocation, omits `pi_and_jailbreak`, or returns an unrecognized status, Secondfire withholds the content and never passes it to the model. Thrown Gmail server errors are also screened fail-closed so unscreened server error text cannot reach the model.
- **Large-chunk `EXECUTION_SKIPPED` recovery:** Multi-chunk payloads with large chunks (`>= 16,000` chars) cap concurrency at 2 instead of 4 to avoid Google translation-service contention. If Google still returns `EXECUTION_SKIPPED` on a large chunk, Secondfire does not abort sibling chunks; once siblings finish, it retries that chunk once alone, and if still skipped splits it into two overlapping halves (within the existing chunk, call, and 90-second caps). If any half still returns `EXECUTION_SKIPPED` or exceeds caps, screening fails closed. Any failure other than `EXECUTION_SKIPPED` keeps immediate fail-closed behavior unchanged.
- **Non-overridable hidden HTML stripped and screened separately:** When screening is active, HTML subtrees that a descendant cannot make visible again — comments (`<!-- ... -->`), `hidden` attributes, `display:none`, `opacity:0`, and zero-dimension boxes with `overflow:hidden` or `overflow:clip` — are removed from the result returned to the model **and** screened in a dedicated separate Model Armor call so hidden instructions are not diluted by long surrounding emails. Benign hidden newsletter preheaders disappear cleanly without blocking the email. Properties that children can override back to visible (such as `font-size:0` used in MJML column layouts, `visibility:hidden`, and same-color text) are kept in the model's copy so visible children never disappear, while still being sent to Model Armor for screening. Oversized payloads above the total character limit are withheld before any HTML analysis runs.
- **Non-text content stripped; text and resource blocks screened in full:** Non-text MCP parts (`image`, `audio`, binary `resource` blobs, `resource_link`) and unreadable binary Base64 payloads are removed from both the screening input and the returned result, with a neutral localized notice containing no filenames or email text. Kept `text` blocks and text `resource` blocks (`resource.text` without `blob`) are screened in full, including `uri`, `mimeType`, `_meta`, `annotations`, field names, and any extra fields that reach the model.
- **Per-message removal with group splitting:** In searches, threads, and event batches with multiple unambiguous messages, Secondfire isolates individual **suspicious, oversized (`too_large`), or unscreenable (`> 5,000` HTML attributes or decode-cap exceeded)** messages via binary-search group splitting (handling 50+ results within the call cap). Those messages are removed with a localized notice while derived outer fields such as `snippet` are dropped, keeping only safe outer metadata (`id`, `threadId`, `historyId`, counts, page tokens). If unattributable text exists outside the message list, or if the remaining set fails the mandatory combined re-screen, the whole result is blocked.
- **Chunking, deduplication, and linear decoding:** Model Armor skips checks above 65,536 tokens and does not decode obfuscated text. Secondfire runs all pre-decoders in strictly linear time:
  - Normalizes Unicode tags, invisible characters, variation selectors, and NFKC in place without multiplying document size, deduplicates identical strings, screens field names that reach the model, and strips unreadable binary Base64 from both count and output.
  - Scans HTML comments, hidden markup, entities, and quoted/unquoted attributes linearly with a hard cap of 5,000 extracted attributes per HTML string (failing closed above the cap with "could not be checked").
  - Decodes URL percent-encoding (`%XX`) and quoted-printable (soft line breaks, `=XX`, and single `=20`/`=09` whitespace escapes, without false triggers on bare `http(s)://` URLs ending in numeric query parameters) in full on short text (`<= 4,000` chars), per line on long multi-line emails, and via merged ±256-character context windows on long single lines (`> 4,000` chars) that stop at `'` and `"` only inside HTML tags (`<...>`).
  - Decodes Base64 across `data:...;base64,`, standard, URL-safe, MIME-wrapped, multiline, space-separated, and short (`< 256`-char) Latin-1/UTF-16 payloads, linearly splitting runs on internal `=` and `/` separators (including preserving Base64 payloads containing `/` after URL path prefixes, alongside `:`, `,`, `&`, `#`, `;`), and extracting valid readable leading prefixes when a Base64 payload is glued to a trailing tail (such as `<base64>-2Bq9xYz0AbC1`).
  - Iterates decoders until fixed point (up to 6 passes; text still changing at the cap fails closed with "could not be checked", not "suspicious").
  - Splits the screened document into overlapping chunks of up to 40,000 characters (and at most 48,000 UTF-8 bytes, staying safely under 65,536 tokens even under worst-case byte tokenization) with 2,000-character overlap, up to 28 chunks, 1,000,000 total characters (matching the MCP payload limit; accommodates 3 realistic 150 KB HTML newsletters in ~21 calls / ~$0.02), up to 4 concurrent calls (capped at 2 for large multi-chunk payloads), and 64 total calls. Payloads above the total limit fail closed with a distinct "too large" message without asking the person to retry.
- **Writes and unlisted tools:** Outgoing arguments are screened before calling Gmail without altering confirmed send arguments. If screening fails on the response after Gmail answered `send_message`, a draft tool, or a known write tool, Secondfire never retries and instructs the person to check Gmail. Unlisted Gmail tools use a distinct cautious refusal that never repeats automatically and does not treat the tool as a message write.
- **Unattended external-email confirmation:** When Google requests confirmation (`elicitation`) during a scheduled or unattended run where no person can answer, Secondfire declines without auto-approving and explains to ask the bot from chat rather than pointing to a non-existent approval card.
- **Pricing (Google Cloud Model Armor):** The first **2 million tokens per month are free**, then **$0.10 USD per million tokens** beyond the free allowance. Token counts include screened requests, responses, overlapping chunks, and decoded views, and exclude LLM, hosting, and logging costs.
- **Known limits and residual risks:**
  - **Prompt injections disguised as ordinary office emails can pass Model Armor:** Live testing showed that social-engineered instructions written as routine IT/compliance/manager emails can pass Model Armor — especially inside long emails. Treat this filter as one defense layer, never the only one: dangerous actions (sending email, forwarding sensitive data, making payments, deleting records) must still require explicit human confirmation.
  - Screening covers only the official Gmail MCP origin (`https://gmailmcp.googleapis.com`). Other mail connectors, already-approved third-party connectors, remote images loaded automatically in the reader, and non-Gmail tools are outside this filter.
  - Base64 glued directly after surrounding alphanumeric text without a separator (for example `prefix<base64>` without whitespace or punctuation such as `=`, `:`, `,`, `&`, `/`, `#`, `;`) is not split out automatically; inside a normal email the block remains unchanged.
  - Very large newsletters with double-wrapped Outlook Safe Links (repeated nested URL-encoded tracking links) can exceed the 1,000,000-character safety cap after URL decoding and fail closed as too large to check.
  - The local pre-decoder intentionally does not decode hex-encoded text, ROT13, single letters separated by spaces, or Cyrillic/homoglyph lookalike substitutions (relying on Model Armor directly for those cases, where an LLM would otherwise need explicit decoding instructions to act on them).
