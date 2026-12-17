# TasteRay Business - Recommendation API & ForMe MCP Server (`@tasteray/business-mcp`)

Official Model Context Protocol (MCP) server for **TasteRay Business**:

- **TasteRay Business - Recommendation API** ([api.tasteray.com](https://api.tasteray.com)) — sub-300ms `Ray Instant` reranking (`POST /v1/choose`), 500–1M+ SKU `Catalog Grounding` (`/v1/catalogs/*`), cold-start explainable recommendations (`POST /v1/recommend`, `POST /v1/explain`), and server-to-server CPS/holdout outcome telemetry (`POST /v1/outcomes`) for any vertical (`streaming`, `ecommerce`, `books`, `games`, `travel`, `food`, `custom`).
- **TasteRay ForMe Widget** ([forme.tasteray.com](https://forme.tasteray.com)) — drop-in `"Is this for me?"` product-page verdict widget (`~16 KB` gzipped, Shadow DOM, `$0` Co-branded with optional 50/50 affiliate CPS split for 100k+ monthly visit publishers; `1 credit / session` White-Label on Growth/Scale/Enterprise).

> **B2B vs. Consumer MCP:** This package (`@tasteray/business-mcp`) is built for **developers, merchants, and catalog operators** integrating TasteRay Business APIs or the ForMe widget into their products and coding workflows. The unscoped consumer package name `@tasteray/mcp` (`tasteray/mcp`) is reserved for the future personal **TasteRay: Your Culture & Entertainment Guide** consumer server.

---

## Quick Start (Works Immediately — No API Key Required)

When `TASTERAY_API_KEY` is omitted, `choose_catalog_items`, `recommend_catalog_items`, `explain_catalog_item`, and `discover_catalog_rows` automatically call TasteRay's keyless demo endpoints (`/v1/demo/*`, including built-in `demo-games-catalog`, `demo-movies-catalog`, `demo-electronics-catalog`, IP rate-limited to 5 req/min and 25 req/day).

Set `TASTERAY_API_KEY` (get a free key with 1,000 credits/month and 500 synced SKUs at [api.tasteray.com/generate-key](https://api.tasteray.com/generate-key)) to switch automatically to authenticated `/v1/*` endpoints with full candidate counts, Catalog Grounding management (`/v1/catalogs/*`), outcome telemetry (`/v1/outcomes`), web grounding, and usage reporting.

### Option 1: Hosted Remote Streamable-HTTP (Recommended — Zero Install)

Official MCP Registry name: `com.tasteray/business-mcp` · Endpoint: `https://api.tasteray.com/mcp` (`2025-03-26` Streamable-HTTP, stateless).

```bash
# Claude Code (keyless demo mode)
claude mcp add --transport http tasteray-business https://api.tasteray.com/mcp

# Claude Code (authenticated with your TasteRay Business API key)
claude mcp add --transport http tasteray-business https://api.tasteray.com/mcp \
  --header "X-API-Key: reco_live_..."
```

### Option 2: Local `stdio` via `npx`

#### Claude Code

```bash
claude mcp add tasteray-business -- npx -y @tasteray/business-mcp
```

With an API key (or directly from GitHub via `npx -y github:tasteray/business-mcp`):

```bash
claude mcp add -e TASTERAY_API_KEY=reco_live_... tasteray-business -- npx -y @tasteray/business-mcp
```

#### Cursor / Claude Desktop / Windsurf (`mcp.json`)

```json
{
  "mcpServers": {
    "tasteray-business": {
      "command": "npx",
      "args": ["-y", "@tasteray/business-mcp"],
      "env": {
        "TASTERAY_API_KEY": ""
      }
    }
  }
}
```

### OpenAI Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.tasteray-business]
command = "npx"
args = ["-y", "@tasteray/business-mcp"]
```

---

## Tools Exposed (13 Tools)

| Tool | Backend Endpoint | Auth | What it does |
|---|---|---|---|
| `choose_catalog_items` | `POST /v1/choose` or `/v1/demo/choose` | Optional | Sub-300ms `Ray Instant` reranker (`150–300 ms` inline / `220–420 ms` with `catalog_id`) returning `% match`, `% confidence`, 0/1 `is_good_pick` & `will_delight`, `satisfaction_tier`, closed `issues` flags (`too_expensive`, `too_long`, `too_intense`, `too_complex`, `style_mismatch`, `constraint_conflict`), custom `0/1` checks, optional `explain_top`, plus `user_id` & `tasteray_profile_token`. |
| `recommend_catalog_items` | `POST /v1/recommend` or `/v1/demo/recommend` | Optional | Ranks inline `items`, recalls from a synced `catalog_id` (`Catalog Grounding`), or generates cold-start picks with written `why_match`, `key_factors`, `potential_concerns`, and `confidence` (`1.8–3.5 s` Ray Fast / `6–12 s` Ray Deep; supports `user_id` & `tasteray_profile_token`). |
| `explain_catalog_item` | `POST /v1/explain` or `/v1/demo/explain` | Optional | Deep single-item fit breakdown (`summary`, `taste_alignment`, `constraint_satisfaction`, `unique_factors`, `potential_concerns`, optional `alternatives`, `1.2–2.5 s` Ray Fast / `4–8 s` Ray Deep; supports `history`, `history_text`, `user_id`, `tasteray_profile_token`, and `catalog_id`). |
| `discover_catalog_rows` | `POST /v1/demo/discover` | Keyless | Generates a mood/theme discovery row strictly over a newline-separated catalog list, dropping any unsent title. |
| `list_catalogs` | `GET /v1/catalogs` | `TASTERAY_API_KEY` | Lists all synced Catalog Grounding namespaces owned by your key plus built-in public demo catalogs (`demo-games-catalog`, `demo-movies-catalog`, `demo-electronics-catalog`). `0` credits. |
| `get_catalog` | `GET /v1/catalogs/:catalog_id` | `TASTERAY_API_KEY` | Inspects SKU count, tier SKU limit, feed URL/format, live stock webhook, and last sync timestamp for one catalog namespace. `0` credits. |
| `configure_catalog` | `POST /v1/catalogs` | `TASTERAY_API_KEY` | Creates or updates a Catalog Grounding namespace (500–1M+ SKUs) with optional `feed_url`, `feed_format` (`auto`, `json`, `ndjson`, `shopify_json`, `google_merchant_xml`), and `live_check_url` webhook. `0` inference credits. |
| `upsert_catalog_items` | `POST /v1/catalogs/:catalog_id/items` | `TASTERAY_API_KEY` | Incrementally upserts up to 1,000 SKUs (`items`) and/or deletes up to 1,000 SKU IDs (`delete_ids`) in a synced catalog. `0` inference credits. |
| `sync_catalog` | `POST /v1/catalogs/:catalog_id/sync` | `TASTERAY_API_KEY` | Triggers an immediate feed pull (JSON, NDJSON, Shopify `products.json`, or Google Merchant XML) into a synced catalog namespace. `0` inference credits. |
| `delete_catalog` | `DELETE /v1/catalogs/:catalog_id` | `TASTERAY_API_KEY` | Permanently deletes a synced catalog namespace and all indexed SKUs owned by your key. `0` credits. |
| `record_outcome` | `POST /v1/outcomes` | `TASTERAY_API_KEY` | Records server-to-server `clicked`, `add_to_cart`, `purchased`, `refunded`, `engaged_stream`, `trial_converted`, or `churn_saved` events (plus `order_id`, `attribution_token`, `value_usd`, `holdout_arm`, `key_revealed`) for CPS/Outcome billing and holdout lift. `0` credits. |
| `get_api_usage` | `GET /v1/usage` | `TASTERAY_API_KEY` | Checks active plan tier, monthly credit allowance (`1,000 credits/month` and `500 synced SKUs` on Free), credit/model/profile breakdown, and outcome attribution rollup. `0` credits. |
| `generate_forme_widget_snippet` | Deterministic local generator | None | Outputs validated HTML, Shopify Liquid (`shopify` / `shopify-liquid`), WooCommerce PHP (`woocommerce` / `woocommerce-php`), or React embed code for `https://forme.tasteray.com/widget.js`. |

## Resources Exposed (4 Resources)

| URI | Source |
|---|---|
| `tasteray-business://docs/api` | Live Markdown API reference from `https://api.tasteray.com/docs.md` |
| `tasteray-business://docs/forme` | Live Markdown ForMe widget install guide from `https://forme.tasteray.com/install.md` |
| `tasteray-business://docs/guide` | Coding-agent integration invariants and smoke tests from `https://api.tasteray.com/ai-assistant-guide.md` |
| `tasteray-business://docs/skill` | Installable Agent Skill from `https://api.tasteray.com/SKILL.md` |

---

## Credit Consumption Matrix

Only HTTP `200` responses consume credits — `4xx`, `5xx`, catalog ingestion (`/v1/catalogs/*`), usage checks (`/v1/usage`), and outcome telemetry (`/v1/outcomes`) consume `0` credits.

| Operation | Model / Mode | Anonymous / Session | Logged-in Personal Profile | Connect TasteRay Rebate (`tr_prof_*`) |
|---|---|---|---|---|
| `POST /v1/choose` (1–25 items; 26–50 = 2x) | Ray Instant (decision model) | 0.5 credit | 1 credit | 0.5 credit |
| `POST /v1/recommend` (1–10 items) | Ray Fast (`fast: true`) | 1 credit | 2 credits | 1 credit |
| `POST /v1/recommend` (1–10 items) | Ray Deep (`fast: false`) | 4 credits | 6 credits | 4 credits |
| `POST /v1/explain` (1 item verdict) | Ray Fast (`fast: true`) | 1 credit | 2 credits | 1 credit |
| `POST /v1/explain` (1 item verdict) | Ray Deep (`fast: false`) | 2 credits | 3 credits | 2 credits |
| Catalog Grounding (`grounding: "catalog"`) | All models (`catalog_id`) | +1 credit | +1 credit | +1 credit |
| Web Search (`grounding: false`) | Default (all models) | +0 credits | +0 credits | +0 credits |
| Web Search (`grounding: "standard"` / `true`) | Ray Deep only | +3 credits | +3 credits | +3 credits |
| Web Search (`grounding: "deep"`) | Ray Deep only | +10 credits | +10 credits | +10 credits |
| ForMe PDP Widget (Co-branded) | `forme.tasteray.com` | $0 (Free) | $0 (Free) | $0 (Free) |
| ForMe PDP Widget (White-Label) | Growth / Scale / Enterprise | 1 credit / session | 1 credit / session | 1 credit / session |

**Profile tier detection:** A request bills as `anonymous` when `user_id`, `history`, and `history_text` are absent, `profile` is at most 400 characters, and `preferences` / `user_preferences` has at most 8 items. Exceeding any of those signals bills as `personal_profile`. Passing a verified Connect TasteRay token (`tasteray_profile_token: "tr_prof_*"`) bills at the `1x` anonymous rate.

---

## Pricing Tiers

20% discount on annual billing across paid tiers:

| Tier | Price | Monthly Credits | Synced Catalog SKUs | Rate Limit | Overage / Highlights |
|---|---|---|---|---|---|
| **Free** | $0 | 1,000 credits | Up to 500 SKUs | 10 req/min | Hard cap · Self-serve at [api.tasteray.com/generate-key](https://api.tasteray.com/generate-key) |
| **Starter** | $49/mo ($39 annual) | 5,000 credits ($0.0098/cr) | Up to 5,000 SKUs | 60 req/min | $10 / 1,000 overage · Email support |
| **Growth** *(Recommended)* | $249/mo ($199 annual) | 30,000 credits ($0.0083/cr) | Up to 50,000 SKUs | 250 req/min | $8.00 / 1,000 overage · Analytics · ForMe White-Label · Priority support |
| **Scale** | $799/mo ($649 annual) | 120,000 credits ($0.0067/cr) | Up to 250,000 SKUs | 600 req/min | $6.50 / 1,000 overage · 99.9% uptime SLA · ForMe White-Label |
| **Enterprise** | From $2,500/mo (or $1,500 60-day pilot) | 500,000+ credits (to $0.0042/cr) | 1,000,000+ SKUs + Live Stock API | 1,500+ req/min | Custom catalog training · White-label · Optional CPS/Outcome track · DPA & SLA |

**CPS / Outcome Performance Track:** Qualified commerce, marketplace, and streaming partners can run on outcome-based pricing (`2.5%` Discovery CPS capped at `$5/item` net of refunds, `15%` Holdout PDP incremental lift or `$0.30` Micro-CPA, VOD Cancel-Flow Save / Engaged Stream / Trial Activation) backed by server-to-server `POST /v1/outcomes` attribution. Monthly billing is the **greater of** earned outcome fees or a **`$0.0040/cr` Wholesale Compute Floor** (`$99/mo` base minimum; **first `25,000 cr` waived in Month 1** on a verified outcomes webhook), with the option to convert at any time to a 12-month Annual Enterprise Credit Commitment.

---

## Response Time Ranges (p50–p90)

| Endpoint & Pipeline | Model Tier | Grounding | Expected Response Time | Credits (Anon / Profile / Linked) |
|---|---|---|---|---|
| `POST /v1/choose` (1–25 items) | Ray Instant | Off (`items` supplied) | **150–300 ms** | 0.5 / 1 / 0.5 cr |
| `POST /v1/choose` (26–50 items) | Ray Instant | Off (`items` supplied) | **250–450 ms** | 1 / 2 / 1 cr |
| `POST /v1/choose` + Catalog Grounding | Ray Instant | Catalog (`catalog_id`, 100k+ SKUs) | **220–420 ms** | 1.5 / 2 / 1.5 cr |
| `POST /v1/choose` + Catalog + Live Stock API | Ray Instant | Catalog + live partner webhook | **300–550 ms** | 1.5 / 2 / 1.5 cr |
| 3-stage pipeline (`Catalog` -> `/v1/choose` + `explain_top: 1..3`) | Ray Instant + Ray Fast | Catalog (`catalog_id`) | **1.4–2.8 s** *(or 220–420 ms + lazy hover)* | 2.5 / 4 / 2.5 cr |
| `POST /v1/explain` (PDP verdict) | Ray Fast (`fast: true`) | Off / Catalog | **1.2–2.5 s** *(+70–150 ms Catalog)* | 1 / 2 / 1 cr (+1 cat) |
| `POST /v1/recommend` (1–10 picks with prose) | Ray Fast (`fast: true`) | Off / Catalog | **1.8–3.5 s** *(1.9–3.7 s Catalog)* | 1 / 2 / 1 cr (+1 cat) |
| `POST /v1/explain` (deep verdict) | Ray Deep (`fast: false`) | Off / Catalog | **4–8 s** | 2 / 3 / 2 cr (+1 cat) |
| `POST /v1/recommend` (deep multi-constraint) | Ray Deep (`fast: false`) | Off / Catalog | **6–12 s** *(6.2–12.5 s Catalog)* | 4 / 6 / 4 cr (+1 cat) |
| `POST /v1/recommend` or `/v1/explain` + Standard Web | Ray Deep (`fast: false`) | Standard Semantic Web (+3 cr) | **9–16 s** *(faster on cache hit)* | 7 / 9 / 7 cr (5 / 6 / 5 explain) |
| `POST /v1/recommend` or `/v1/explain` + Deep Web | Ray Deep (`fast: false`) | Deep Web Verification (+10 cr) | **14–25 s** | 14 / 16 / 14 cr (12 / 13 / 12 explain) |

---

## Related Resources

- **Agent Skills (`SKILL.md`):** [api.tasteray.com/SKILL.md](https://api.tasteray.com/SKILL.md) · [forme.tasteray.com/SKILL.md](https://forme.tasteray.com/SKILL.md)
- **AI Catalogs:** [api.tasteray.com/.well-known/ai-catalog.json](https://api.tasteray.com/.well-known/ai-catalog.json) · [forme.tasteray.com/.well-known/ai-catalog.json](https://forme.tasteray.com/.well-known/ai-catalog.json)
- **API Docs (HTML / Markdown):** [api.tasteray.com/docs](https://api.tasteray.com/docs) · [api.tasteray.com/docs.md](https://api.tasteray.com/docs.md) · [api.tasteray.com/ai-assistant-guide.md](https://api.tasteray.com/ai-assistant-guide.md)
- **Starter Examples & Cold-Start Benchmark:** [github.com/tasteray/business-api-examples](https://github.com/tasteray/business-api-examples)
- **ForMe Widget:** [forme.tasteray.com](https://forme.tasteray.com) · [forme.tasteray.com/install](https://forme.tasteray.com/install)
- **B2B Architecture Guides:** [www.tasteray.com/business](https://www.tasteray.com/business)

## Development

```bash
bun install
bun run verify
```

## License

MIT — Copyright (c) 2026 TasteRay, Inc.
