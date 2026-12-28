# Margin Chat

**Think in the margins.** Margin Chat is an AI notebook where you highlight any passage and ask about it in the margin, so the answer becomes its own linked note instead of scrolling away in a chat. Every note is a plain Markdown file in your own vault, and a map shows how all of it connects.

Use it to study a subject, read papers and books with an AI beside you, research a topic across many sources, or keep a personal knowledge base (a second brain or Zettelkasten) that works with Obsidian.

**Try it at [marginchat.com](https://www.marginchat.com)**, in the browser, as a desktop app for Mac, Windows and Linux, or as a Chrome extension.

![Highlighting a sentence in a note about rapamycin and asking why a late start matters: the answer opens as a side document beside the note, linked to the sentence](docs/media/readme/ask-ai-side-document.gif)

## Why Margin Chat

Chats scroll away. Ideas shouldn't.

- **Branch, don't scroll.** Highlight a sentence and ask about it. The answer opens beside the document as a new note, joined to the exact passage it came from, and the original stays where you left it.
- **Keep what you learn.** Every document, AI answer and margin note is a Markdown file in your vault, with Obsidian-style `[[wiki links]]` back to where it came from. Your notes are never locked inside the app.
- **See the shape of it.** Open the map and your notes become a graph you can arrange, cluster and grow.

## Features

### Ask AI about any passage

Select text and choose **Ask AI**. Answer in a side document beside the original, or right in the document. Use OpenAI, Anthropic Claude, Google Gemini, xAI Grok or Hugging Face models with your own keys, or the hosted models on the Plus plan.

### Margin notes

Keep a private thought next to the line that sparked it. Notes sit in the margin beside their passage and are saved as small linked documents.

![Selecting a phrase and writing a margin note beside it, which stays next to its passage](docs/media/readme/margin-note.gif)

### Map view

Every document is a card and every link is a line. Zoom out to see how topics cluster, and zoom in until the cards become documents you can read and edit in place.

- **Canvas**: place notes where you want them, drag to arrange, drag from one card to another to link them.
- **Focus**: center one note and see only what links to and from it.
- **Clusters**: group notes by their links or by meaning, and let AI name each cluster.
- **Search and Explore**: add notes from Wikipedia, the web or an AI answer straight onto the map.

![Opening the map beside a note and walking from note to note: each click centers the map on that note and opens it beside](docs/media/readme/map-view.gif)

### Search the whole vault

Press <kbd>Cmd</kbd>/<kbd>Ctrl</kbd> + <kbd>K</kbd> to search by words and by meaning. Results open as a preview of the passage itself, with your search terms highlighted, so you find the line, not just the file. Or choose **Answer from my vault** for a short answer written only from your own notes, with each claim cited.

![Searching the vault for deep sleep and getting an answer written only from your own notes](docs/media/readme/vault-search.gif)

### Learn anything with a roadmap

Type what you want to learn and AI drafts a roadmap: stages, lessons in order, and what each one unlocks. The whole roadmap is one document: each lesson is a heading in its page with its notes under it. Choose **✦ Explain** and the lesson gets a document of its own that AI writes into, for you to annotate, question and keep. Or paste a link to a course outline and the roadmap follows it.

![Typing a goal, drafting a roadmap with AI, and opening the first lesson in Learn](docs/media/readme/roadmap-learn.gif)

### Explore beyond your notes

Walk through Wikipedia's topics on the map like shelves in a library, tap any topic for details written by AI, and keep what you find as a note in your vault.

![Walking from Health into Physical fitness on Wikipedia, reading AI details about cardiorespiratory fitness, and saving it as a note](docs/media/readme/explore-wikipedia.gif)

### Read in another language

Switch any document to Language mode and tap a word: see its meaning from Wiktionary, machine translation and AI in this sentence, then rate how well you know it.

![Opening a Spanish note in Language mode and tapping words to see their meanings](docs/media/readme/language-reader.gif)

### Your second brain in every AI app

Connect the AI apps you already pay for to your vault through Margin Chat's MCP server at `https://www.marginchat.com/api/mcp`. While you chat in Claude, ChatGPT, Gemini, Muse or your coding agent, it can search and read your notes, and save what you make together as new documents or additions to old ones. It can bring its own earlier text up to date in place, but your own lines are never changed and nothing is ever deleted, and documents you hide from AI stay out.

![Your AI apps connect to Margin Chat's MCP server by signing in or with a token, and the server searches, reads and adds to your vault](client/public/connect/ai-apps-to-margin-chat.svg)

| App | Connects with | Can save |
| --- | --- | --- |
| [Claude apps](https://www.marginchat.com/connect#claude) (web, desktop, phone) | Sign in, as a custom connector | Yes |
| [Claude Code](https://www.marginchat.com/connect#claude-code) | Token, with `claude mcp add --scope user` | Yes, and can [save every session automatically](docs/claude-code-autosave.md) |
| [ChatGPT](https://www.marginchat.com/connect#chatgpt) | Sign in, in developer mode | Business, Enterprise and Edu only; Plus and Pro search and read |
| [Gemini](https://www.marginchat.com/connect#gemini) | Sign in, as a custom app | Yes, on eligible personal accounts |
| [Meta Muse](https://www.marginchat.com/connect#muse) and [Muse Code](https://www.marginchat.com/connect#muse-code) | Token | Yes |
| [Cursor](https://www.marginchat.com/connect#cursor), [VS Code](https://www.marginchat.com/connect#vscode) and other MCP clients | Token | Yes |

Make tokens in Margin Chat under **Profile → Agents**, one per app, and tick **Can create documents and add to them** for apps that should save. Step-by-step guides for each app are at **[marginchat.com/connect](https://www.marginchat.com/connect)**; the technical reference is [docs/mcp-server.md](docs/mcp-server.md). Connecting needs the Plus or Cloud plan, because the server reads your cloud vault.

### And the rest

- **Agent mode.** Switch Ask AI to Agent and it works through your notes on its own, searching the vault, reading pasted web pages and PDFs, searching the web on Muse Wonder, and showing each step. It asks you a short question when a request is unclear, and drafts edits and new documents that change nothing until you approve them.
- **Your vault, your files.** Connect a folder on your computer (works with an Obsidian vault), sync it to the cloud, or import a zip. PDFs and images become documents you can annotate.
- **Voice typing.** Dictate into any document and watch the words appear while you talk.
- **Chrome extension.** Open your workspace on top of any web page, highlight a passage and ask about it, and save pages and links to your vault with their source.
- **Desktop app.** Electron app for Mac, Windows and Linux that keeps itself up to date.
- **Bring your chat history.** Import a ChatGPT export and continue any old chat as Markdown in your vault.

## Plans

- **Free**: bring your own AI keys, keep your vault on your device.
- **Cloud**: cloud vault and sync across devices, with your own keys.
- **Plus**: hosted AI with monthly usage credit, plus the cloud vault and the Chrome extension.

Current prices are at [marginchat.com/pricing](https://www.marginchat.com/pricing).

## How it's built

| Part | Where | Stack |
| --- | --- | --- |
| Web app | [`client/`](client) | React 19, Vite, TypeScript, Tiptap editor |
| API | [`server/`](server), [`api/`](api) | Node, Postgres with pgvector, Vercel Blob for vault files |
| Desktop app | [`desktop/`](desktop) | Electron |
| Chrome extension | [`extension/`](extension) | Manifest V3, Vite |
| Shared formats | [`packages/`](packages) | Vault Markdown, frontmatter and relation contracts |

More detail lives in [`docs/`](docs): the Markdown vault format ([markdown-vault.md](docs/markdown-vault.md)), map exploration ([graph-map-exploration.md](docs/graph-map-exploration.md)), search ([search-and-exploration.md](docs/search-and-exploration.md)), billing ([billing.md](docs/billing.md)) and releases ([production-releases.md](docs/production-releases.md)).

## Running it locally

You need [Bun](https://bun.sh) 1.3.9 and Docker (for Postgres).

```sh
bun install
cp .env.example .env          # add at least one AI provider key
bun run db:start              # Postgres with pgvector in Docker
MIGRATION_DATABASE_URL=postgresql://margin_chat:margin_chat@127.0.0.1:5432/margin_chat \
  bun run db:migrate --target local --expected-host 127.0.0.1 --expected-database margin_chat
bun run dev                   # API on :8787 and the web app on http://localhost:5173
```

To work on the frontend only against the live backend, see [docs/local-frontend.md](docs/local-frontend.md).

Other useful commands:

```sh
bun test                      # all tests
bun run build                 # production build of the web app
bun run desktop:install && bun run desktop:dev   # desktop app on the dev server (see docs/desktop-dev.md)
bun run desktop:app           # build and open the real Mac app locally
bun run build:extension       # Chrome extension; load extension/dist unpacked (see extension/README.md)
```

Every commit on `main` is released to production once CI passes; see [docs/production-releases.md](docs/production-releases.md).
