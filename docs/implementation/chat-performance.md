# Chat Switching Performance

Chat navigation is designed to keep GTK's main loop responsive even when the local conversation database or the selected transcript is large. This document records the performance constraints so future transcript features do not reintroduce selection lag.

## User-visible behavior

- Selecting a conversation changes the active chat immediately and lets GTK paint before an uncached transcript is built.
- The four most recently used conversation views keep their GTK widget trees, so switching back to a recent chat normally reuses the existing view.
- The chat manager keeps up to four loaded transcripts during ordinary browsing. It protects the selected chat, running responses, transient chats and pending changes, even if this puts the cache over its limit. Reopening an evicted chat reads its record from disk.
- Usage calculates totals one chat at a time. It uses in-memory messages for open chats and reads other records without adding them to the cache.
- A long conversation initially shows its latest 32 messages. Use **Show earlier messages** above the transcript to load the preceding page. This only windows the presentation; no history is deleted.
- When a page boundary falls inside an Agent Mode reasoning or tool sequence, Cusco includes up to six earlier context messages so the sequence is not shown without its lead-in.
- The chat sidebar initially exposes 50 summary IDs and appends another page near the scroll boundary. `Gtk.ListView` recycles the visible row widgets instead of retaining one widget tree per chat.

## Root causes and mitigations

| Previous bottleneck | Mitigation |
|---|---|
| Startup parsed every message in every chat and each mutation rewrote the complete transcript database. | `conversations.json` is now a lightweight summary/search index. Full transcripts live in private per-chat records under `conversations.json.d/`, hydrate on first use, and persist independently. |
| The sidebar created a permanent `Gtk.ListBoxRow` for every chat. | A virtualized `Gtk.ListView` receives IDs in pages of 50 and rebinds a bounded set of row widgets while scrolling. |
| Full-text sidebar and Shell searches required all transcripts in memory. | Each summary carries a fixed-size Bloom filter. Search rejects definite non-matches from the index, reads only possible record candidates, and verifies exact message text so false positives never become user-visible matches. |
| Selecting a row serialized and atomically rewrote the complete conversation database. | Active selection is stored in the small `conversations.json.state` sidecar. Selecting the already active chat is a no-op. |
| Every switch rebuilt every message widget, including chats the user had just viewed. | A four-entry least-recently-used view cache retains recent GTK transcript trees. Cache fingerprints invalidate a view when its conversation or visual theme changes. |
| Opening a long chat materialized its entire history synchronously. | Only the latest 32 messages are initially materialized, with explicit backward pagination. |
| An uncached transcript monopolized the GTK main loop while its widgets were created. | Its first render is deferred until GTK gets an idle turn, then widget creation is split into batches with an 8 ms time budget. A stale batch is cancelled when the user selects another chat. |
| Collapsed reasoning/tool bodies, code highlighting, and image previews still performed expensive work during selection. | Collapsed content is lazy, syntax work is queued at low priority, and bounded image previews are decoded asynchronously before texture creation. |
| Streaming text repeatedly rebuilt the full response and every message widget for small deltas. | Provider fragments are joined into visible snapshots at most once per 33 ms presentation window. The renderer preserves completed block widgets and updates only the mutable Markdown or code tail, while progressively slowing very long output. Streaming deltas remain in memory until a terminal persistence point. |

## Persistence boundaries

`conversations.json` is the version 2 conversation-summary index. Each full transcript is stored in a hashed record beneath `conversations.json.d/`; IDs are not used as file paths. The index, transcript records, and `conversations.json.state` selection sidecar use same-directory temporary files and atomic replacement. Directories are mode `0700` and files are mode `0600`.

Record updates create constant-size markers under `conversations.json.pending-index.d/` before replacement. A successful index commit clears the corresponding markers. If the process exits between record and index commits, the next startup reads only the marked records and repairs their summaries before exposing the database; it does not scan or hydrate unaffected transcripts. Per-record markers also keep a large first-run migration linear instead of repeatedly rewriting a growing journal.

Opening a version 1 monolithic database writes every normalized per-chat record first and commits the summary index last. An interrupted migration therefore leaves the original database authoritative and can be retried. Metadata-only changes to an unloaded chat merge with its existing record without hydrating that transcript into the manager. Deletion commits the index before removing the now-unreferenced record, favoring a harmless orphan over an index entry that points to missing data.

If the index cannot be parsed or migration cannot complete, the manager enters a read-only recovery state for that session. Cusco may show an in-memory welcome chat, but it does not persist over the unreadable database and tells the user that existing history was left unchanged.

Mutations outside an active response stream remain durable immediately. Assistant streaming is the exception: intermediate text, reasoning, artifact, and usage deltas update the normalized in-memory conversation without rewriting the full database. Successful completion or the stopped-response transcript update persists the result, and the window close handler performs a final safety flush. If the process exits abnormally during a response, the newest unflushed partial delta can be lost; completed messages and the already-persisted user message remain durable.

Keep these boundaries intentional. A new navigation-only property belongs in the sidecar or another small state store; it should not force a transcript rewrite. A new streaming field should participate in the completion/stopped-response flush and close safety flush.

## Rendering constraints

The transcript and view limits live in `src/chat/conversation.js` and `src/chat/transcriptRenderer.js`.

- `MAX_CACHED_TRANSCRIPTS = 4`
- `MAX_CACHED_CONVERSATION_VIEWS = 4`
- `CONVERSATION_MESSAGE_PAGE_SIZE = 32`
- `CONVERSATION_PAGE_CONTEXT_LIMIT = 6`
- `CONVERSATION_LIST_PAGE_SIZE = 50`
- `CONVERSATION_RENDER_BATCH_BUDGET_US = 8000`
- `PROVIDER_CONTENT_CALLBACK_INTERVAL_MS = 33`
- `CONTENT_UPDATE_INTERVAL_MS = 33`, increasing to 100 ms after 25,000 characters and 250 ms after 100,000 characters
- `STREAMING_USAGE_UPDATE_INTERVAL_MS = 100`
- artifact previews decode at `360 × 240` and retain at most 24 cached paintables

Treat these as responsiveness and memory tradeoffs, not arbitrary presentation defaults. Increasing page or cache sizes should be accompanied by measurements on large, media-rich transcripts.

Streaming completion intentionally performs one canonical full render. This replaces any temporary stabilization used for incomplete Markdown, applies the selectable-text state, and catches provider final-event replacements without paying for a full widget-tree rebuild on every preceding token.

## Verification

Measure the idle window separately from history processing. In a temporary GNOME desktop, deferring WebKit until the first HTML preview reduced fresh-window resident memory from 274 to 246 MiB. In a separate GJS process, saving a 2.25 million character ASCII message peaked at 59 MiB, down from 210 MiB. These measurements depend on the runtime and graphics driver.

For a repeatable cache check, use the conversation-store smoke test. It reads 48 chats for Usage, then switches between them with a pending write, a busy response and an unsaved draft. The test checks cache occupancy, token counts, search and recovery of evicted messages.

Run the normal source checks after changing navigation, persistence, or message rendering:

```sh
scripts/check.sh
```

The smoke coverage verifies automatic version 1 migration, summary-only startup, one-chat hydration and persistence, indexed full-text search, selection without transcript rewrites, deferred streaming flushes, sidebar page boundaries, and transcript page boundaries that preserve Agent Mode context.

For interactive profiling, use a copy of a real database and alternate between cached and uncached chats containing markdown, code, reasoning, tools, and image artifacts. Measure the row-click handler separately from time-to-visible transcript; a fast handler can still hide expensive idle work.

The optimization pass was checked on a representative 5.6 MB database containing 60 chats and 1,310 messages. On the development machine, row-click handling stayed around 0.98–1.27 ms, uncached chats became visible in 15.3–24.4 ms, and a cached return took about 1.09 ms. These are reference measurements, not portable CI thresholds; compare regressions on the same machine and dataset.
