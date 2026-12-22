# Gmail safety screening with Google Cloud Model Armor

Secondfire can screen outgoing arguments (`sanitizeUserPrompt`) and incoming results (`sanitizeModelResponse`) for the official Gmail MCP origin (`https://gmailmcp.googleapis.com`) using a regional Google Cloud Model Armor template before any email content reaches the model, history, recovery cache, or memory.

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

## 2. Create a minimal service account

1. Create a dedicated service account for Model Armor screening only.
2. Grant only the minimal invocation role: **`roles/modelarmor.user`** (Model Armor User). Do not grant project editor, admin, or Gmail roles.
3. Generate a JSON key for that service account, store it outside the repository with restrictive permissions (`chmod 600`), and mount it read-only into both the API and worker containers (for example `/run/secrets/model-armor-sa.json`).

## 3. Configure the installation

Set both environment variables on the API and worker processes:

```env
SECONDFIRE_GMAIL_MODEL_ARMOR_TEMPLATE=projects/<project-id>/locations/<location>/templates/<template-id>
SECONDFIRE_GMAIL_MODEL_ARMOR_CREDENTIALS_FILE=/run/secrets/model-armor-sa.json
```

When configured, Secondfire authenticates to `https://oauth2.googleapis.com/token` with an RS256 JWT signed by the service account key using Node's built-in `node:crypto` module (no external Google auth dependency).

## 4. Behavior, limits, and costs

- **Fail-closed:** If Model Armor is unreachable, times out, returns HTTP 401/403/429/5xx, skips any filter (`EXECUTION_SKIPPED`), returns a partial/failed invocation, omits `pi_and_jailbreak`, or returns an unrecognized status, Secondfire withholds the content and never passes it to the model.
- **Per-message removal:** In searches and threads with multiple unambiguous messages, suspicious messages are removed while clean messages remain only after the remaining payload passes a combined re-screen. If messages cannot be separated cleanly, the whole result is blocked.
- **Chunking and decoding:** Model Armor skips checks above 65,536 tokens and does not decode Base64, URL percent-encoding, HTML entities, or hidden HTML markup. Secondfire checks both original text and decoded views (including hidden HTML, comments, attributes, entities, zero-width characters, URL encoding, and Base64/Base64URL), splits large payloads into overlapping chunks well under the token limit with bounded concurrency, and blocks payloads above the total size cap.
- **Writes (`send_message`, `create_draft`):** Outgoing arguments are screened before calling Gmail without altering confirmed send arguments. If screening fails on the response after Gmail answered a write, Secondfire does not retry the write and instructs the person to check Sent mail or Drafts in Gmail.
- **Pricing (Google Cloud Model Armor):** The first **2 million tokens per month are free**, then **$0.10 USD per million tokens** beyond the free allowance. Token counts include screened requests, responses, overlapping chunks, and decoded views, and exclude LLM, hosting, and logging costs.
- **Residual risks:** Screening covers only the official Gmail MCP origin (`https://gmailmcp.googleapis.com`). Other mail connectors, already-approved third-party connectors, remote images loaded automatically in the reader, and non-Gmail tools are outside this filter.
