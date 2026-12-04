# Memory

Bots remember what matters between conversations, and you can read, download or delete anything they
keep.

## What a bot remembers

Each bot writes notes as it works: your preferences, facts about the job, what it tried. Its notes are
indexed in a file called `MEMORY.md`.

You can also just tell it: "remember that invoices go to the finance folder".

A bot keeps its notes short, one fact per line. When something changes, it rewrites the old note
instead of adding a second one, and it deletes notes that no longer hold. It keeps at most 4 KB of
notes in `MEMORY.md` (a self-hosted server can raise this with `RAKAZO_BOT_MEMORY_MAX_KB`), merging
or removing notes to make room. You can still add more by hand.

To see what a bot remembers, click its name at the top of the chat and open **Memory**. Each note can
be edited, downloaded or deleted. In the mobile app, the notes are in the bot's chat settings, where
you can edit or delete them.

## Shared memory

Some things every bot should know, such as your name, your company, or how you like reports
written. Those go in **Shared memory**: every bot in the [space](./spaces.md) reads these notes and
keeps them up to date.

Find it in **Settings → Memory**, on the web, desktop and mobile apps.

## Space rules

**Space rules** are instructions for every agent in a space, including agents created later.
Open **Settings → Memory → Space rules** on web, desktop or mobile to edit them. They are stored
as `RULES.md` in shared memory (`user` scope, with no agent), separately from ordinary notes.

Only people who belong to the space can edit these rules. Agents cannot create, replace or delete
them through memory tools. The document cannot be deleted; clear its contents to stop
applying rules. Files in an agent's computer are separate from the memory database and cannot
change the shared instructions; agents may write a workspace file named `RULES.md`.

Every agent run receives the rules after its own instructions, including group chats, routines
and messages from other people. The rules do not appear in the ordinary, untrusted durable memory
block. Missing, empty or whitespace-only rules leave the generated instructions unchanged.

Agents receive at most **8 KB (8,192 UTF-8 bytes)** of rule content. If the document is larger,
the beginning is included with an explicit truncation notice. Memory settings show a warning,
including while editing an oversized draft. The full document remains saved, so nothing is lost.
The `memory.budget` API reports this separate rules budget as well as the ordinary memory budget.

New spaces receive an empty rules document alongside shared memory. For existing spaces, opening
the shared Memory screen creates it if missing. Concurrent opens reuse one document and never
replace rules written only by people. If any revision of an existing rules document has a source
run, the document is moved to `RULES.agent-saved.<document-id>.md` with its content and revision
history intact, and empty rules are created. Until that first opening, agent-written rules are
excluded from run memory. Account imports skip shared rules and their revisions, reporting the
number of skipped rules documents in `skippedSpaceRules`; people can enter rules in Memory settings
after reviewing the imported data. Bot memory and nested paths such as `memory/RULES.md` remain
ordinary documents that people can edit and delete.

## Knowledge provenance (version 1)

Learning and instruction authority are separate. A bot may learn from people, other bots and
outside-derived replies in a conversation it can access. That knowledge stays in the receiving
Space's private or deliberately shared memory. Learning does not grant access to another Space.

The source policy is deliberately conservative:

- Every bot message, old reply, summary and recalled memory is derived data. Reusing it never
  certifies that its source was clean or makes it an owner instruction.
- Conversation learning preserves speakers' names, and recall keeps provider attribution when
  available. These identify sources; they do not grant authority or certify factual correctness.
- Semantic recall and reflection remain derived even when the bank belongs to the same bot or
  the provider omits its optional outside-bank attribution.
- Automatic recall includes only bot-owned and deliberately shared Space banks. Imported banks require explicit recall and its fresh-input action protections.
- Stored history and automatic recall do not change current owner permissions. Fresh outside
  input, including explicit semantic recall and reflection, keeps existing action protections.

There is no per-run clean flag or ancestry graph. This avoids both claiming that old replies can
attest a clean source and making ordinary work wait on provenance bookkeeping. Cross-bot learning
remains enabled, and sharing knowledge never bypasses the receiving Space's access checks.

## Open work

Separate from memory, each bot keeps a short list of **Open work**: things it has started and not
finished. It is in the bot's settings. You can add items for it, or mark them complete.

With daily check-ins on, an item nobody touches for 14 days is set aside automatically. Set-aside
items wait behind **Show more**, where you can reopen them, and the bot can still read them.

## Memory across spaces

Memory never crosses [spaces](./spaces.md). A bot in one space can't read notes from another.
