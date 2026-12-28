# Workspace formats

This package owns the versioned workspace document, Markdown codec, and their
domain types. The `.mjs` files are the canonical, editable implementation; the
`.d.mts` files describe its TypeScript API. There is no generated server copy or
build prerequisite. Node server startup, Bun watch mode, and Vite/Vercel imports
all resolve these same modules.

- `@margin-chat/workspace-contracts/markdown` provides the Markdown codec.
- `@margin-chat/workspace-contracts/server` defaults legacy document reads to
  `strict`: orphan annotations reject the document, and empty documents are valid.
- `@margin-chat/workspace-contracts/browser` defaults legacy document reads to
  `recovery`: orphan annotations are skipped, and empty documents return `null`
  so the browser can use its existing fallback.
- Both entry points accept `{ mode: "strict" | "recovery" }` explicitly. They
  share envelope, identity, and item-kind checks, optional-field defaults, and
  note ordering. Invalid item kinds and malformed envelope arrays are rejected
  in both modes. Full field validation remains at the persistence boundary.

These legacy document policies do not change Markdown discovery: an empty vault
remains empty, and temporarily orphaned annotation files remain preserved on disk.
Markdown updates preserve original source bytes outside fields actually edited by
the app. Keep those preservation tests when changing the codec.

New Markdown uses manifest version 5, while versions 3 and 4 remain readable. The
YAML header's `margin-chat: |-` field holds an indented JSON registry with
`schemaVersion: 3`. Current blocks use `<ai id="…">` / `<user id="…">` wrappers;
AI-origin blocks edited by a user use `edited-by="user"`. Schema version 4
(guard "frontmatter format 6") wraps each run of same-author lines once, lists
the run's line IDs in `registry.runs`, and ends each line in
`referencedBlockIds` with an Obsidian block ID (`blockReference: "inline"` or
`"line"`); the encoder writes version 3 when neither applies. Original messages and
note bodies remain header history when editable blocks exist, leaving one visible
current body. Stable IDs support merging and moves; whole-block authorship is
normalized as `ai`, `user`, or `mixed`. A compatibility comment prevents older
readers from treating the new structure as a plain note.

`encodeReadableMarkdown`, `decodeReadableMarkdown`, `isReadableMarkdown`, and `markedBlockIds`
bridge the readable representation and legacy JSON-bearing marker format.
Readers accept both representations. Preserve legacy fixtures and test actual
readable-source edits as well: decoding every test input would miss regressions
in external editing, newline preservation, and header updates. Reading a legacy
file leaves it intact; an authored edit can migrate it to the current format.

Generated paths share the vault root, start with the title, and include a short stable ID suffix.
App-managed title changes rename the file and update managed incoming links;
external paths remain stable. Path aliases preserve old relationship targets.
Test same-title offline creation, renames, external filenames, and byte
preservation alongside codec round trips.

Run `bun test tests/workspace-contracts.test.ts tests/workspace-model.test.ts
tests/workspace-markdown.test.ts tests/vault-workspace.test.ts
tests/editable-document.test.ts tests/incremental-workspace.test.ts
tests/vault-merge-anchors.test.ts` after changes.
The contract tests include native Node loading, malformed input, read-policy
differences, and browser/server byte preservation parity.

Roadmaps (`roadmap.mjs`) are ordinary documents with frontmatter `type: "roadmap"`
and a `roadmap: { version: 1, stages, nodes }` entry in the registry. Nodes point
at a document or block (`target: { docId, blockId? }`) and carry personal
`status`/`proof`; prerequisites come from `depends-on` relations between target
documents plus a node's own `dependsOn` for block targets. A step can also live in
the roadmap's own page: its target is then the roadmap document itself and
`blockId` names a `###` heading there, with the step's notes on the lines under
it; such a node keeps a `title`, and a stage may name its `##` heading with
`blockId`. Readers keep valid entries and drop malformed ones
(`normalizeRoadmap`). Run `bun test tests/roadmap.test.ts`.
