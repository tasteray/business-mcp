# TasteRay Business - Recommendation API & ForMe MCP Server (`@tasteray/business-mcp`)

Official Model Context Protocol (MCP) server for **TasteRay Business**:

- **TasteRay Business - Recommendation API** ([api.tasteray.com](https://api.tasteray.com)) — sub-300ms `Ray Instant` reranking (`POST /v1/choose`), 500–1M+ SKU `Catalog Grounding` (`/v1/catalogs/*`), and cold-start explainable recommendations (`POST /v1/recommend`, `POST /v1/explain`) for any vertical (`streaming`, `ecommerce`, `books`, `games`, `travel`, `food`, `custom`).
- **TasteRay ForMe Widget** ([forme.tasteray.com](https://forme.tasteray.com)) — drop-in `"Is this for me?"` product-page verdict widget (`~16 KB` gzipped, Shadow DOM, `$0` Co-branded; `1 credit/session` White-Label on Growth/Scale/Enterprise).

> **B2B vs. Consumer MCP:** This package (`@tasteray/business-mcp`) is built for **developers, merchants, and catalog operators** integrating TasteRay Business APIs or the ForMe widget into their products and coding workflows. The unscoped consumer package name `@tasteray/mcp` (`tasteray/mcp`) is reserved for the future personal **TasteRay: Your Culture & Entertainment Guide** consumer server.

---

## Quick Start (Works Immediately — No API Key Required)

When `TASTERAY_API_KEY` is omitted, `choose_catalog_items`, `recommend_catalog_items`, `explain_catalog_item`, and `discover_catalog_rows` automatically call TasteRay's keyless demo endpoints (`/v1/demo/*`, including built-in `demo-games-catalog`, `demo-movies-catalog`, `demo-electronics-catalog`, IP rate-limited to 5 req/min and 25 req/day).

Set `TASTERAY_API_KEY` (get a free key with 1,000 credits/month and 500 synced SKUs at [api.tasteray.com/generate-key](https://api.tasteray.com/generate-key)) to switch automatically to authenticated `/v1/*` endpoints with full count, `Catalog Grounding`, web grounding, and usage reporting.

### Option 1: Hosted Remote Streamable-HTTP (Recommended — Zero Install)

Official MCP Registry name: `com.tasteray/business-mcp` · Endpoint: `https://api.tasteray.com/mcp` (`2025-03-26` Streamable-HTTP, stateless).

```bash
# Claude Code (keyless demo mode)
claude mcp add --transport http tasteray-business https://api.tasteray.com/mcp

# Claude Code (authenticated with your TasteRay Business API key)
claude mcp add --transport http tasteray-business https://api.tasteray.com/mcp \
  --header "X-API-Key: reco_live_..."
```

### Option 2: Local `stdio` via GitHub (`npx`)

#### Claude Code

```bash
claude mcp add tasteray-business -- npx -y github:tasteray/business-mcp
```

With an API key:

```bash
claude mcp add -e TASTERAY_API_KEY=reco_live_... tasteray-business -- npx -y github:tasteray/business-mcp
```

#### Cursor / Claude Desktop / Windsurf (`mcp.json`)

```json
{
  "mcpServers": {
    "tasteray-business": {
      "command": "npx",
      "args": ["-y", "github:tasteray/business-mcp"],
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
args = ["-y", "github:tasteray/business-mcp"]
```

---

## Tools Exposed

| Tool | Backend Endpoint | Auth | What it does |
|---|---|---|---|
| `choose_catalog_items` | `POST /v1/choose` or `/v1/demo/choose` | Optional | Sub-300ms `Ray Instant` reranker (`150–300 ms` inline / `220–420 ms` with `catalog_id`) returning `% match`, `% confidence`, 0/1 `is_good_pick` & `will_delight`, `satisfaction_tier`, structured `issues`, and custom `0/1` checks. |
| `recommend_catalog_items` | `POST /v1/recommend` or `/v1/demo/recommend` | Optional | Ranks inline `items`, recalls from a synced `catalog_id` (`Catalog Grounding`), or generates cold-start picks with written `why_match`, `key_factors`, `potential_concerns`, and `confidence` (`1.8–3.5 s` Ray Fast). |
| `explain_catalog_item` | `POST /v1/explain` or `/v1/demo/explain` | Optional | Deep itemized fit breakdown (`summary`, `taste_alignment`, `constraint_satisfaction`, `unique_factors`, `potential_concerns`, `alternatives`, `1.2–2.5 s` Ray Fast / `4–8 s` Ray Deep). |
| `discover_catalog_rows` | `POST /v1/demo/discover` | Keyless | Generates a mood/theme discovery row strictly over a newline-separated catalog list, dropping any unsent title. |
| `get_api_usage` | `GET /v1/usage` | `TASTERAY_API_KEY` | Checks active plan tier, monthly credit allowance, outcome rollup, and current usage. |
| `generate_forme_widget_snippet` | Deterministic local generator | None | Outputs validated HTML, Shopify Liquid (`main-product.liquid`), WooCommerce PHP (`functions.php`), or React embed code for `https://forme.tasteray.com/widget.js`. |

## Resources Exposed

| URI | Source |
|---|---|
| `tasteray-business://docs/api` | Live Markdown reference from `https://api.tasteray.com/docs.md` |
| `tasteray-business://docs/forme` | Live Markdown install guide from `https://forme.tasteray.com/install.md` |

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
