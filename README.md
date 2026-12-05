# Health Claim Review

Public offer page for an expert-signed health claim review ($500 flat, delivered in 3 days) for health, wearable and sensor startups, plus the claim checker used to draft each review memo. Static HTML/CSS, progressive JavaScript, one Vercel Function, private Vercel Blob storage. No payment processor.

## Local development

Requires Node 20+. No pre-commit hooks are configured.

```sh
npm ci
npm start   # page and real request handler on port 3000
npm test
```

Without storage credentials, valid submissions return 503 and show a retry/email fallback, never a fake success. Unit tests inject storage and network calls and need no credentials.

## Deploy to Vercel

1. The Vercel project is linked to this repository; pushes to `main` deploy to production. `vercel.json` serves `public` plus `api/request.mjs` with no framework.
2. A **private** Blob store is connected to the project. The SDK uses the project's Vercel-managed credentials (or `BLOB_READ_WRITE_TOKEN`). Never expose a token to client code.
3. The production page must be public, without Vercel deployment authentication.

### Read new requests

Open the Vercel project's **Storage → private Blob store**. Requests are JSON files under `review-requests/YYYY-MM-DD/<id>.json` with name, email, link, optional customers note, timestamp and the $500 offer. Only project members can read them. No confirmation email is sent; reply manually.

### Request handling

`POST /api/request` validates required fields, length limits, email format, the site/deck link (http or https only), content type, body size and same-origin browser submissions, with a honeypot for basic bots. It confirms only after the private Blob write resolves, has no read endpoint and never logs submitted details. With JavaScript, the form waits for an explicit `{saved:true}`; without it, success is a 303 to the thank-you page.

## Claim checker

Run it on an order to draft the memo the expert edits and signs:

```sh
npm run check -- --url https://example.com --company "Acme" --customers "sleep clinics" --out memo.md
npm run check -- --file deck-text.txt --company "Acme" --out memo.md
npm run check -- --text "Our ring is clinically proven to improve deep sleep by 30%." --mode rules
```

For each claim it searches PubMed (NCBI E-utilities), counts all results and systematic reviews, meta-analyses and randomized trials, cites the top studies by PMID, rates the claim supported, weak or unsupported, and drafts safer wording for weak and unsupported claims. The memo ends with a sign-off block for `[Expert name, credential]` and an evidence-review disclaimer (not legal, medical or regulatory advice).

Two modes:

- **LLM mode** (default when `AI_GATEWAY_API_KEY` is set): a model on Vercel AI Gateway (`CHECKER_MODEL`, default `openai/gpt-5`, which runs on the free tier; Claude models need prepaid AI Gateway credit) extracts claims, writes the PubMed query, reads the retrieved abstracts, rates each claim and rewrites it. It may cite only PMIDs that were actually retrieved. Any LLM failure falls back to rules for that step. AI Gateway needs a credit card on the Vercel team before keys can run any model.
- **Rules mode** (`--mode rules`, or no key): keyword-based claim extraction, wording flags (“proven”, numbers, “first”, “accurate”, disease and prediction language), evidence thresholds and template rewrites. Good for a first pass; the expert should edit the rewrites.

Optional: `NCBI_API_KEY` and `NCBI_EMAIL` raise PubMed rate limits. PDFs are not parsed; paste deck text into a file and use `--file`.

`samples/lumen-memo.md` (rules mode) and `samples/lumen-memo-ai.md` (AI mode, openai/gpt-5) are sample runs on lumen.me. They are unreviewed drafts, not findings about that company.
