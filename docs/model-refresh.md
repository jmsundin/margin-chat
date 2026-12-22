# Refreshing the AI model catalog

A scheduled Claude session runs this checklist every week (Monday morning, Jon's time) and opens a pull request when a provider has released a model the app should offer. Jon can also ask for a run at any time ("check for new models").

## 1. Check each provider's own pages

| Provider | Models | Prices |
| --- | --- | --- |
| Anthropic | https://platform.claude.com/docs/en/about-claude/models/overview | https://platform.claude.com/docs/en/about-claude/pricing |
| OpenAI | https://developers.openai.com/api/docs/models | https://developers.openai.com/api/docs/pricing |
| Google | https://aistudio.google.com/docs/models | https://aistudio.google.com/docs/pricing |
| xAI | https://docs.grok.com/docs/models | same page |
| Meta | https://dev.meta.ai/docs/models | https://dev.meta.ai/docs/pricing-rate-limits |
| Hugging Face | https://router.huggingface.co/v1/models (sort by `created`; each host lists its price) | same |

Offer a new model when it replaces one in the picker (a newer Opus, Sonnet, Astra, Flash and so on) or fills a clear gap. Skip image, voice, video, embedding, limited-access and cyber-only models. Note deprecations and announced price changes in the PR.

## 2. Files to change

- `client/src/lib/services.ts`: the picker. The first model of a provider is its default. A replaced model moves to `LEGACY_MODELS` so saved chats keep it.
- `server/lib/backendModels.mjs`: `DEFAULT_MODEL_IDS` and `MODEL_IDS_BY_SERVICE` (keep old IDs).
- `packages/workspace-contracts/modelPrices.mjs`: list prices; bump `MODEL_PRICES_CHECKED_AT`.
- `server/chat/modelRoutingEvidence.mjs`: one line per new model for Auto.
- `server/chat/modelProfiles.mjs`: fast, reasoning and summary picks, if a replaced model is named there.
- `server/chat/providers.mjs`: `ANTHROPIC_FALLBACK_MODELS` for new Opus, Sonnet and Fable models.
- `.env.example`: the `*_MODEL` defaults.
- `docs/config/hosted-prices-YYYY-MM-DD.json`: a copy of the newest file plus the new OpenAI, Anthropic, xAI and Meta models. Hosted (paid) users get an error on any model missing from the `HOSTED_MODEL_PRICES_JSON` Vercel variable, so the PR must tell Jon to paste the new file there. Point `tests/anthropic-provider.test.ts` at the new file.
- Tests: `tests/models.test.ts`, `tests/model-profiles.test.ts`, and the Jev suite pin in `scripts/jev-evaluation/fixtures.mjs` (bump `EVALUATION_VERSION`, update `PINNED_SUITE_FINGERPRINT` to the value `tests/jev-evaluation.test.ts` reports).

The database does not list model IDs (migration 0043), so no migration is needed for a new model.

## 3. Pull request

Run `bun test` on the files above, open the PR against `main`, and list: models added, defaults changed, models moved to legacy, price changes, and any Vercel variables Jon must update (`HOSTED_MODEL_PRICES_JSON`, and `ANTHROPIC_MODEL` / `OPENAI_MODEL` / `GEMINI_MODEL` / `HUGGINGFACE_MODEL` if Vercel pins an older default). If nothing changed, open no PR.
