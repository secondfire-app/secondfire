# Read-only ledger connector

Freefall can read due dates and compare journal entries in the bot owner's private chat. Each installation grants the chosen reads to one account, Space, bot, HTTPS endpoint and company. After web or outside content the bot can still use those reads, so grant only the operations and company it needs. Each request covers up to 31 inclusive days and 100 lines. Multiple requests can cover a longer period.

## Before enabling

[Passepartout lists WebAPI reads for both Scadenzario and Primanota](https://www.passepartout.net/news/nuova-versione-2023g---mexal-e-passcom). Its release notes do not define a wire format. This connector speaks the gateway contract below. A deployment needs a compatible service mapping the local accounting API to this contract. Verify its actual version, license, line identifiers, amount signs, currencies and date conventions in a test company first. No vendor path or login is assumed.

Use a separate service account restricted upstream to reading one company. Provision a separate bearer credential for this gateway only. The gateway must enforce these rights independently, reject unexpected revisions before reading and increment its revision when the connection, permissions, field mapping or operation changes. A server declaring read-only access cannot prove the upstream account's privileges.

## Owner consent and revocation

With Freefall, custom APIs and permanent approvals enabled, use the authenticated `capabilities.install` RPC in the target Space. Review the endpoint, bot, company, operations and revision together. Supply the dedicated token separately in the encrypted `credential` input, never in the URL or configuration. Example request shape before adding the credential:

```json
{
  "kind": "api",
  "name": "Demo ledger",
  "source": "https://ledger.example.test/books",
  "config": {
    "ledger": {
      "consent": "read-only-ledger-v1",
      "botId": "demo-bot",
      "company": "DEMO",
      "revision": "one",
      "operations": ["due", "journal"]
    }
  }
}
```

Include only the operations you approve. Installation is the standing consent. Existing action restrictions can still require confirmation. Remove the installation in connected tools or via `capabilities.remove` to revoke future calls. Reinstall and consent again after a definition, endpoint or credential change. Existing personal installation and secret policies apply. No new table is needed.

## Gateway contract v1

All requests use GET on that exact HTTPS endpoint with bearer authentication. Redirects fail. Return HTTP 200 and JSON under 128 KiB. Every query includes `company`, `revision` and `operation`. Return only these documented fields.

- At installation, `operation=describe` checks the dedicated account. Example response:
  `{"company":"DEMO","revision":"one","scope":"read-only","operations":["due","journal"]}`
- For `operation=due` or `operation=journal`, filter by the requested `from` and `to` dates (inclusive ISO calendar days) and `limit=100`. If more rows exist, return an error or set `complete` to false. Never silently truncate. Example response:

```json
{
  "company": "DEMO",
  "revision": "one",
  "scope": "read-only",
  "operation": "due",
  "complete": true,
  "rows": [{ "reference": "line-1", "date": "2026-01-03", "currency": "EUR", "amountMinor": 350 }]
}
```

Use a unique line reference of 1–64 ASCII letters, digits or `._/-`, a three-letter uppercase currency and a signed integer amount in minor units. Dates represent the due date or posting date respectively. For comparison, the model supplies an additional `expected` array with the same four fields. The application keeps it local to the comparison. It returns the checked count and differences by reference with a missing side represented by null. Invalid, duplicate, out-of-range, excessive or incomplete data fails the whole read.
