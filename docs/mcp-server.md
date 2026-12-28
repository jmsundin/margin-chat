# MCP server for outside agents

Margin Chat is an [MCP](https://modelcontextprotocol.io) server at
`https://www.marginchat.com/api/mcp`. With it, agents like Claude Code, Cursor
and VS Code can search and read a member's cloud vault using the same tools
Agent mode uses. With a write token, they can also add documents.

This page is the technical reference. Step-by-step setup for each AI app
(Claude, Claude Code, ChatGPT, Gemini, Meta Muse, Muse Code, Cursor and VS Code)
is at [marginchat.com/connect](https://www.marginchat.com/connect)
(`client/src/components/landing/ConnectAppsPage.tsx`).

## Who can connect

- Plus, Cloud and admin accounts. Their vault is stored in the cloud, so the
  server can read it. Free accounts and desktop vaults that are never synced
  live only on the member's device, so the server can't reach them.
- Each member makes their own tokens in **Profile → Agents**. A token is shown
  once, is named after the agent it's for, lasts up to a year and can be revoked
  at any time. The table stores only the token's SHA-256 hash
  (`marginchat_mcp_tokens`, migration `0018_mcp_tokens`). Each account can hold
  up to 20 tokens.
- If a member's subscription lapses, their tokens stay but stop working (403)
  until they subscribe again.

## Reading tools (every token)

| Tool | What it does |
| --- | --- |
| `search_vault` | Searches by title, words and meaning across documents, notes, chats, uploads and vault PDFs (`server/chat/agent/vaultTools.mjs`). Each result with recorded authorship carries `authorship: { humanLines, totalLines, lastActor }`. Optional `author` filters by those totals: `mine` (at least one line by the member), `not-mine` (none), `ai`, `agent`, `import` or `any` (the default). The filter applies to the 20 results returned. |
| `read_document` | Reads one item by `document_id`. Long text is cut at 60,000 characters. With `include_authorship: true` a document or note also returns its `revision_id`, `agent_edit` policy, totals and `blocks`: each block's lines with `text`, `sha256`, `author` and `origin_revision_id`. Authorship stops after about 60,000 characters of lines and says `authorship_truncated: true`; the read itself never fails for it. Without the flag, the answer is unchanged. |
| `get_document_blame` | Who wrote each line of a document or note (optionally one `block_id`): per line `sha256`, `author: { type, label }`, `origin_revision_id` and `origin_at`, plus totals by author type. `inferred: true` means no sidecar was recorded yet and authors were read from the block wrappers. |
| `list_related` | Lists the item's parent, children, typed relations and links in both directions. |
| `search` / `fetch` | The same search and read in the shapes ChatGPT's connectors and deep research expect. |
| `read_roadmap` | A roadmap's stages and steps in order (`server/mcp/roadmapTools.mjs`): each step's `step_id`, `title`, `status` (`not-started`, `learning`, `done`, `skipped`), `optional` and `needs` (step ids that come first). A step kept in the roadmap's own page has `in_page: true` and its `notes` (the lines under its heading); a step that is a document of its own has a `document_id`. `roadmap` is the document_id, or the link of the page a roadmap was made from with `create_roadmap`, so an app can check whether a page already has one. |

## Writing tools (tokens that can add documents)

When a member makes a token, they choose whether it **Can create documents and
add to them**. That choice is the token's `write` scope. A write token can add,
and can update lines the member didn't write in place. It can never change or
move the member's own lines (see [line authorship](line-authorship.md)), and it
can never remove content, whoever wrote it: an app updates the vault, it doesn't
delete from it. No tool deletes or renames a document, changes a title or frontmatter, or changes a
document's agent-edit policy.

| Tool | What it does |
| --- | --- |
| `create_document` | Writes a new plain Markdown file at the vault root, named after the title (`Title.md`, then `Title 2.md` and so on). Its frontmatter holds `margin-chat-id: mcp-<uuid>`, `title`, `created`, `updated` and `created-by` (the token's name). Optional `relations` add typed links such as `part-of: ["[[Launch plan]]"]`, which show on the map. |
| `append_to_document` | Adds Markdown at the end of a document, as a new paragraph block after its last block, or at the end of a note or plain file. Chats are refused. |
| `update_document` | Line edits to a document or note: `replace_lines`, `insert_lines` (each naming a `block_id` and lines numbered as in `base_revision_id`, with `expected_sha256` for every line replaced) and `append_block`. There is no delete, and `replace_lines` can't be empty. Up to 50 operations, each `new_text` at most 20,000 characters, applied together or not at all. Optional `reason` (280 characters) is kept with the revision. There is no whole-document replace. |
| `create_roadmap` | Makes a study roadmap from an outline the app read on a page (a course, certification path or syllabus): `title`, optional `goal` (Markdown for the roadmap's own page), `source_url`, `parent_document_id` (written as `part-of`) and `stages` in order, each with `steps` in order. A step has a `title` and optional `notes` (Markdown), `source_url` (the lesson), `key`, `needs` (keys of other steps) and `optional`. The roadmap is one app document: each stage is a `##` heading in its page and each step a `###` heading under it, with the notes and a `Source:` link on the lines below, written by the app's own Markdown codec, so it opens in Learn like a Draft with AI roadmap. No document is made per step; a step becomes one only when the user asks in the app (Make this a document, Explain, Dive deeper). A roadmap with a `source_url` gets an id from that link, so the same page again is refused with `code: "ROADMAP_EXISTS"` and the existing `document_id`. Up to 50 stages and 300 steps per call. |
| `add_to_roadmap` | Adds steps to an existing roadmap: each entry of `stages` either names an existing `stage_id` (steps go at its end) or is a new stage at the end. `needs` may name keys from the call or existing `step_id`s. New steps are written into the roadmap's own page, under their stage's heading (a stage without one gets it at the page's end). Existing steps, their progress and the roadmap's other links are kept; only the roadmap file changes. A roadmap whose page can't be written to (a chat that was made a roadmap) still gets a document per new step. |
| `read_page_file` | The source of an HTML page in the vault (a game or tool played there) or of a text file in that page's folder: `path`, with `offset` and `limit` (at most 60,000 characters) to read in parts, or `search` for exact text. An empty `path` lists pages and the files beside them. Returns the `revision_id` an edit needs. |
| `edit_page_file` | Changes such a file in place: `edits` (each `old_text` must occur exactly once and is replaced by `new_text`; up to 40) with `base_revision_id`, or `content` for the whole file or a new file in a page's folder. The version replaced is kept under `.margin-chat/page-versions/` (the newest 20 per file). Notes, PDFs, pictures, pages hidden from AI and anything outside a page's folder are refused. |

### Updating a document

The intended workflow is **read → blame → patch lines that aren't the
member's → update with preconditions**: `read_document` with
`include_authorship` (or `get_document_blame`), then `update_document` with the
`revision_id` and line hashes just read.

The server (`server/mcp/authorshipTools.mjs`, `server/vault/provenance/update.mjs`)
checks, in order, and refuses the whole update at the first problem, saving nothing:

| Code | When |
| --- | --- |
| `UNSUPPORTED_KIND` (400) | A chat transcript, or a document made from an uploaded file or PDF. |
| `DOCUMENT_LOCKED` (403) | The member set `agent-edit: locked`. Appending still works. |
| `STALE_REVISION` (409) | `base_revision_id` isn't the current revision (`current_revision_id` says what is). |
| `LINE_CHANGED` (409) | A line's `expected_sha256` doesn't match. |
| `OVERLAPPING_OPERATIONS` (400) | Two operations touch the same lines of one block. |
| `REMOVAL_NOT_ALLOWED` (403) | An operation is `delete_lines`, a `replace_lines` whose `new_text` is blank, or a `replace_lines` that cuts most of a long passage: at least 200 characters of text (not counting spaces) replaced by less than half as much. Applies to every line, whoever wrote it, and in documents set to `agent-edit: open` too. |
| `PROTECTED_AUTHORSHIP` (403) | An operation replaces or moves a line by the member or by Unknown. `protected_lines` lists up to 10 as `{ block_id, line, author_label, snippet }`. |

Inserting lines between the member's lines is allowed: insertion isn't
modification. A document whose `agent-edit` is `open` lets the update touch the
member's lines too; only the member sets that, in the app. After applying the
operations, the server diffs the result once more and checks that every
protected line came through unchanged and in order. That way a bug in applying
operations can't slip past the check. The result is written in the app's own file
format, and block wrappers follow the line authors (`<ai>`, `<user>`, or
`edited-by="user"` when mixed). It is read back to confirm exactly the
intended lines changed, then saved like any other write. The answer gives
`revision_id`, `previous_revision_id`, `changed: { added, modified, deleted }`
and the document's `authorship: { humanLines, totalLines }`.

A refusal comes back as a tool error whose text is the JSON of
`{ ok: false, code, status, error, ... }`.

All three tools save with the vault's normal commit (`server/mcp/writeTools.mjs`)
and answer with the new `revision_id`. They answer only once the write can be
read back: its [line authorship](line-authorship.md) is recorded (every line
it adds is credited to the token, by the name the member gave it) and the
projection `read_document` reads has caught up. If that projection is still
behind, the answer carries `projection: "pending"` instead of implying the
text is readable.
An append is based on the file's current revision, so if another device edited
the file at the same moment, the append is refused and the agent is told to read
again. Before saving, each new or changed file is parsed back, and anything that
wouldn't read as the same item is refused. Open apps pick up changes on their
next sync, which runs every 15 seconds.

Documents the user marks "Hide from AI" (frontmatter `hide-from-ai: true`) are
never searched, returned, blamed or updated. Search by meaning embeds
the query, and that cost goes to the member's own OpenAI key or their Plus
credit, the same as searching in the app.

## Protocol

`server/mcp/index.mjs` implements Streamable HTTP without sessions. Each `POST`
carries one JSON-RPC message and gets back one JSON answer, or `202` for a
notification. `GET` and `DELETE` return `405` because no server stream or
session is ever opened. Supported protocol versions are 2025-11-25, 2025-06-18,
2025-03-26 and 2024-11-05. Requests without a valid token get `401` with
`WWW-Authenticate: Bearer resource_metadata="…/.well-known/oauth-protected-resource"`,
which is how connectors find the sign-in described below.

## Connecting a client

Claude Code:

```sh
claude mcp add --scope user --transport http margin-chat https://www.marginchat.com/api/mcp \
  --header "Authorization: Bearer mc_mcp_…"
```

To save every Claude Code session into the vault automatically, see
[Save Claude Code sessions automatically](claude-code-autosave.md).

`--scope user` makes it work in every folder; without it Claude Code only
uses it in the folder where the command ran.

Cursor (`~/.cursor/mcp.json`) and most other clients:

```json
{ "mcpServers": { "margin-chat": { "url": "https://www.marginchat.com/api/mcp",
  "headers": { "Authorization": "Bearer mc_mcp_…" } } } }
```

VS Code (`.vscode/mcp.json`) names the top-level key `servers`:

```json
{ "servers": { "margin-chat": { "type": "http", "url": "https://www.marginchat.com/api/mcp",
  "headers": { "Authorization": "Bearer mc_mcp_…" } } } }
```

Use the `www.` host. `marginchat.com` redirects to it, and some clients (Meta
Muse among them) refuse to follow the redirect.

## Signing in from ChatGPT and claude.ai (OAuth)

ChatGPT and claude.ai add Margin Chat as a custom connector with the address
`https://www.marginchat.com/api/mcp`. They don't need a token; they use OAuth 2.1
as the MCP authorization spec describes (`server/mcp/oauth.mjs`):

1. The first request gets `401`, whose header points to
   `/.well-known/oauth-protected-resource` (RFC 9728). That names this site as
   the authorization server, and `/.well-known/oauth-authorization-server`
   (RFC 8414) lists the endpoints below. On Vercel both paths are rewritten to
   the API handler (`vercel.json`).
2. The connector registers itself at `POST /api/oauth/register` (RFC 7591).
   Clients are public (`token_endpoint_auth_method: none`), and redirect URIs
   must be HTTPS, or plain HTTP to localhost for desktop agents.
3. It sends the member to `/oauth/authorize`, the app's consent page
   (`client/src/components/OAuthConsent.tsx`). The member signs in if needed and
   sees "Connect {app} to your vault?". When the connector asks for
   `vault:write`, a checkbox lets the member also allow adding documents. It
   starts checked and can be turned off. The page's answer goes to
   `POST /api/oauth/authorization`, which only the app itself can call.
4. The connector swaps the code at `POST /api/oauth/token` with PKCE (S256
   only). Codes last 10 minutes and work once. It gets a 1-hour access token
   (`mc_mcp_…`) and a refresh token (`mc_mcpr_…`). Each refresh replaces both
   tokens. A connection left unused for 90 days has to sign in again.
5. `POST /api/oauth/revoke` (RFC 7009) ends a connection.

A connection is stored as a row in `marginchat_mcp_tokens` with its
`client_id`. Only hashes are kept (migration `0019_mcp_oauth`, which also adds
`marginchat_oauth_clients` and `marginchat_oauth_codes`). Connecting the same app
again replaces its earlier connection. Connections appear in **Profile →
Agents** as "Signed-in app" and can be revoked there like tokens, and they count
toward the 20 per account. The same plan rule applies: only Plus, Cloud and
admin accounts can approve a connection.

Scopes are `vault:read` (the reading tools) and `vault:write` (the writing tools
as well).
