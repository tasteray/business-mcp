import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  PACKAGE_VERSION,
  TasteRayApiError,
  TasteRayBusinessClient,
} from './api-client.js';
import type { ApiResult, TasteRayClientConfig } from './api-client.js';
import { generateForMeSnippet } from './forme-snippet.js';

export const SERVER_NAME = 'tasteray-business-mcp';
export const SERVER_TITLE = 'TasteRay Business - Recommendation API & ForMe MCP Server';
export const SERVER_VERSION = PACKAGE_VERSION;

export const SERVER_INSTRUCTIONS = [
  'TasteRay Business - Recommendation API MCP server (https://api.tasteray.com/mcp): sub-300ms Ray Instant reranking (`choose_catalog_items` -> `POST /v1/choose`), live 500–1M+ SKU Catalog Grounding (`catalog_id` plus `list_catalogs`, `get_catalog`, `configure_catalog`, `upsert_catalog_items`, `sync_catalog`, `delete_catalog`), explainable catalog ranking (`recommend_catalog_items` -> `POST /v1/recommend`), single-item fit evaluation (`explain_catalog_item` -> `POST /v1/explain`), mood discovery rows (`discover_catalog_rows`), CPS/outcome & holdout attribution telemetry (`record_outcome` -> `POST /v1/outcomes`), credit/usage & outcome rollups (`get_api_usage` -> `GET /v1/usage`), and TasteRay ForMe PDP widget embed snippets (`generate_forme_widget_snippet`).',
  'Use `choose_catalog_items` for sub-300ms structured reranking (% match, % confidence, 0/1 `is_good_pick` & `will_delight`, `satisfaction_tier`, issue flags, and custom 0/1 checks), `recommend_catalog_items` for multi-item ranking with written reasons, `explain_catalog_item` for a single item, `discover_catalog_rows` for strict catalog-only mood shelves, the catalog tools to manage synced SKU namespaces, `record_outcome` for conversion/refund/holdout telemetry, and `generate_forme_widget_snippet` for embed code.',
  'Do not use to place e-commerce orders, mutate inventory, process payments, or stream media files. Set `TASTERAY_API_KEY` for authenticated `/v1/*` endpoints (up to 50 evaluated items on `/v1/choose`, up to 10 picks on `/v1/recommend`, catalog management, and outcome telemetry), or omit auth for free keyless `/v1/demo/*` calls (including built-in `"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`).',
].join('\n\n');

const READ_ONLY_OPEN_WORLD = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const READ_ONLY_CLOSED_WORLD = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_IDEMPOTENT_CLOSED_WORLD = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const WRITE_IDEMPOTENT_OPEN_WORLD = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const DESTRUCTIVE_CLOSED_WORLD = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const CATALOG_ID_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]{1,79}$/;

const CatalogIdSchema = z
  .string()
  .min(2)
  .max(80)
  .regex(
    CATALOG_ID_REGEX,
    'Must be 2-80 chars starting with a letter or digit, containing only letters, digits, hyphens, or underscores.'
  );

const HttpsUrlSchema = z
  .string()
  .url()
  .refine((value) => new URL(value).protocol === 'https:', 'Must be an HTTPS URL.');

const FeedFormatSchema = z.enum(['auto', 'json', 'ndjson', 'shopify_json', 'google_merchant_xml']);

const JsonPrimitiveSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const FlatRecordSchema = z.record(
  z.string(),
  z.union([JsonPrimitiveSchema, z.array(JsonPrimitiveSchema)])
);

const CatalogItemSchema = z.object({
  id: z.string().min(1).describe('Your catalog identifier (SKU, media ID, or slug).'),
  name: z.string().min(1).describe('Human-readable item title or product name.'),
  description: z.string().optional().describe('Short catalog description, specs, or synopsis.'),
  metadata: FlatRecordSchema.optional().describe(
    'Optional structured attributes (price, year, genre, brand, platform, tags).'
  ),
});

const CatalogSyncItemSchema = z.object({
  id: z.string().min(1).max(160).describe('Partner SKU or catalog item identifier.'),
  name: z.string().min(1).max(240).describe('Display title or product name.'),
  description: z.string().max(1200).optional().describe('Short product description, specs, or synopsis.'),
  category: z.string().max(120).optional().describe('Category or genre label.'),
  price: z.number().nonnegative().optional().describe('Numeric item price for hard price filtering.'),
  currency: z.string().max(8).optional().describe('Currency code such as "USD" or "EUR".'),
  in_stock: z.boolean().optional().describe('Whether the item is currently in stock / available.'),
  region: z.string().max(80).optional().describe('Availability region such as "GLOBAL", "US", or "EU".'),
  platform: z.string().max(80).optional().describe('Platform or storefront label such as "Steam", "PS5", or "Netflix".'),
  url: z.string().max(1024).optional().describe('Canonical product or title URL.'),
  image_url: z.string().max(1024).optional().describe('Product or poster image URL.'),
  tags: z.array(z.string()).max(30).optional().describe('Searchable tags or keywords (max 30).'),
  metadata: FlatRecordSchema.optional().describe('Optional extra structured item attributes.'),
});

const HistoryItemSchema = z.object({
  item: z.string().min(1).describe('Previously consumed or purchased item name.'),
  rating: z.string().min(1).describe('Flexible rating, e.g. "loved", "5 stars", "skipped".'),
  metadata: FlatRecordSchema.optional().describe(
    'Optional structured attributes for the past item (price, year, genre, brand, tags).'
  ),
});

const UserIdSchema = z
  .string()
  .min(1)
  .max(256)
  .optional()
  .describe(
    'Optional pseudonymous logged-in user identifier from your system. Bills at personal_profile tier unless Connect TasteRay is linked.'
  );

const TasteRayProfileTokenSchema = z
  .string()
  .min(1)
  .max(512)
  .optional()
  .describe(
    'Optional Connect TasteRay linked-account token (tr_prof_*). Waives the personal_profile surcharge (1x anonymous credit rate).'
  );

interface SharedContextArgs {
  profile?: string;
  constraints?: Record<string, unknown>;
  history?: Array<unknown>;
  history_text?: string;
  user_id?: string;
  tasteray_profile_token?: string;
}

function populateSharedContext(
  context: Record<string, unknown>,
  args: SharedContextArgs
): Record<string, unknown> {
  if (args.profile?.trim()) context.profile = args.profile.trim();
  if (args.constraints) context.constraints = args.constraints;
  if (args.history && args.history.length > 0) context.history = args.history;
  if (args.history_text?.trim()) context.history_text = args.history_text.trim();
  if (args.user_id?.trim()) context.user_id = args.user_id.trim();
  if (args.tasteray_profile_token?.trim()) {
    context.tasteray_profile_token = args.tasteray_profile_token.trim();
  }
  return context;
}

function formatJsonResult(payload: unknown, isError = false) {
  return {
    ...(isError ? { isError: true } : {}),
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

function formatApiResult(result: ApiResult, treatMissingKeyAsError = false) {
  const isMissingKey = treatMissingKeyAsError && result.mode === 'demo' && result.status === 401;
  return formatJsonResult(result, isMissingKey);
}

function formatErrorResult(error: unknown) {
  if (error instanceof TasteRayApiError) {
    return {
      isError: true,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: error.message,
              status: error.status,
              endpoint: error.endpoint,
              response: error.body,
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message = error instanceof Error ? error.message : String(error);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }, null, 2) }],
  };
}

export function createTasteRayBusinessServer(config: TasteRayClientConfig = {}): McpServer {
  const client = new TasteRayBusinessClient(config);

  const server = new McpServer(
    {
      name: SERVER_NAME,
      title: SERVER_TITLE,
      version: SERVER_VERSION,
    },
    { instructions: SERVER_INSTRUCTIONS }
  );

  server.registerTool(
    'choose_catalog_items',
    {
      title: 'Sub-300ms Rerank & Evaluate Catalog Items (Ray Instant)',
      description:
        'Fast non-generative reranker & structured taste evaluator (`POST /v1/choose` or keyless `/v1/demo/choose`). Latency & credits: 150–300 ms inline for 1–25 items (0.5 cr anon / 1 cr personal profile / 0.5 cr Connect TasteRay; 26–50 items: 250–450 ms, 2x credits), 220–420 ms with `catalog_id` Catalog Grounding (+1 cr; 300–550 ms with live stock webhook), or 1.4–2.8 s with `explain_top: 1..3` Stage-L3 Ray Fast prose (+1 cr anon / +2 cr profile). Evaluates inline `items` (1–50) or recalls from a synced `catalog_id` (including built-in `"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`), returning calibrated `match_percent`, `confidence_percent`, 0/1 `is_good_pick` & `will_delight`, `satisfaction_tier`, structured `issues` flags (`too_expensive`, `too_long`, `too_intense`, `too_complex`, `style_mismatch`, `constraint_conflict`), and optional caller `custom_checks`.',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {
        vertical: z
          .string()
          .min(1)
          .describe('Domain or vertical noun, e.g. "games", "movies", "books", "electronics".'),
        preferences: z
          .array(z.string().min(1))
          .optional()
          .describe('List of structured taste or feature preferences (provide `preferences` or `profile`).'),
        profile: z
          .string()
          .max(4000)
          .optional()
          .describe('Free-text description of the buyer, viewer, or session (max 4,000 chars; provide `profile` or `preferences`).'),
        constraints: FlatRecordSchema.optional().describe(
          'Hard constraints such as {"max_price": 20, "platform": "Steam", "region": "GLOBAL"}.'
        ),
        history: z
          .array(HistoryItemSchema)
          .max(50)
          .optional()
          .describe('Optional list of past items with ratings (max 50 entries).'),
        history_text: z
          .string()
          .optional()
          .describe('Optional free-text summary of past likes and dislikes.'),
        user_id: UserIdSchema,
        tasteray_profile_token: TasteRayProfileTokenSchema,
        items: z
          .array(CatalogItemSchema)
          .max(50)
          .optional()
          .describe('Candidate catalog items to evaluate (1–50 with API key; up to 12 keyless). Provide `items` or `catalog_id`.'),
        catalog_id: CatalogIdSchema.optional().describe(
          'Synced Catalog Grounding namespace ID (or built-in `"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`).'
        ),
        custom_checks: z
          .array(
            z.object({
              id: z
                .string()
                .min(1)
                .max(40)
                .describe('Short snake_case key returned in custom_checks, e.g. "good_for_gift".'),
              question: z
                .string()
                .min(5)
                .max(240)
                .describe('Yes/no question evaluated as 0 or 1 per item (5–240 chars).'),
            })
          )
          .max(5)
          .optional()
          .describe('Up to 5 custom 0/1 evaluation questions answered per candidate.'),
        count: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('Maximum number of ranked candidates to return.'),
        recall_limit: z
          .number()
          .int()
          .min(5)
          .max(50)
          .optional()
          .describe('Candidate pool size recalled from `catalog_id` before reranking (default 25).'),
        explain_top: z
          .number()
          .int()
          .min(0)
          .max(3)
          .optional()
          .describe('Optional 0–3: attach Ray Fast written prose explanations on the top winners (+1 cr anon / +2 cr profile; authenticated keys only).'),
        language: z
          .string()
          .optional()
          .describe('Locale code for optional `explain_top` prose, e.g. "en_US" or "pl_PL".'),
      },
    },
    async (args) => {
      if ((!args.preferences || args.preferences.length === 0) && !args.profile?.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide at least one entry in `preferences` or a non-empty `profile` string.',
            },
          ],
        };
      }
      if ((!args.items || args.items.length === 0) && !args.catalog_id?.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide candidate `items` or a `catalog_id` (e.g. "demo-games-catalog", "demo-movies-catalog", "demo-electronics-catalog").',
            },
          ],
        };
      }

      const context: Record<string, unknown> = {};
      if (args.preferences && args.preferences.length > 0) context.preferences = args.preferences;
      populateSharedContext(context, args);

      const options: Record<string, unknown> = {};
      if (args.count !== undefined) options.count = args.count;
      if (args.recall_limit !== undefined) options.recall_limit = args.recall_limit;
      if (args.explain_top !== undefined) options.explain_top = args.explain_top;
      if (args.language !== undefined) options.language = args.language;
      if (args.catalog_id?.trim()) options.grounding = 'catalog';

      const payload: Record<string, unknown> = {
        vertical: args.vertical,
        context,
      };
      if (args.items && args.items.length > 0) payload.items = args.items;
      if (args.catalog_id?.trim()) payload.catalog_id = args.catalog_id.trim();
      if (args.custom_checks && args.custom_checks.length > 0) payload.custom_checks = args.custom_checks;
      if (Object.keys(options).length > 0) payload.options = options;

      try {
        const result = await client.choose(payload);
        return formatApiResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'recommend_catalog_items',
    {
      title: 'Recommend or Rank Catalog Items',
      description:
        'Rank inline catalog `items`, recall from a synced `catalog_id` (including built-in `"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`), or generate cold-start recommendations for any vertical, returning written fit explanations (`why_match`, `key_factors`, `potential_concerns`) and confidence scores via `/v1/recommend` (or keyless `/v1/demo/recommend`, max 3 picks). Latency & credits: Ray Fast (`fast: true`) 1.8–3.5 s (1 cr anon / 2 cr profile / 1 cr linked); Ray Deep (`fast: false`) 6–12 s (4 cr anon / 6 cr profile / 4 cr linked); Catalog Grounding +1 cr; opt-in web grounding `standard` (+3 cr, 9–16 s) or `deep` (+10 cr, 14–25 s) on Ray Deep. Use `choose_catalog_items` for sub-300ms reranking or `explain_catalog_item` to evaluate a single item.',
      annotations: READ_ONLY_OPEN_WORLD,
      inputSchema: {
        vertical: z
          .string()
          .min(1)
          .describe('Domain or vertical noun, e.g. "movies", "books", "games", "headphones", "coffee", "travel".'),
        preferences: z
          .array(z.string().min(1))
          .optional()
          .describe('List of structured taste or feature preferences (provide `preferences` or `profile`).'),
        profile: z
          .string()
          .max(4000)
          .optional()
          .describe('Free-text description of the buyer, viewer, or context (max 4,000 chars; provide `profile` or `preferences`).'),
        constraints: FlatRecordSchema.optional().describe(
          'Hard filter constraints as key-value pairs, e.g. {"max_price": 200, "avoid": ["gore"]}.'
        ),
        history: z
          .array(HistoryItemSchema)
          .max(50)
          .optional()
          .describe('Optional list of past items with ratings (max 50 entries) to personalize ranking.'),
        history_text: z
          .string()
          .optional()
          .describe('Optional free-text summary of past likes and dislikes when structured history is unavailable.'),
        user_id: UserIdSchema,
        tasteray_profile_token: TasteRayProfileTokenSchema,
        items: z
          .array(CatalogItemSchema)
          .optional()
          .describe(
            'Optional candidate catalog items to rank; when supplied, TasteRay ranks only items from this list.'
          ),
        catalog_id: CatalogIdSchema.optional().describe(
          'Optional synced Catalog Grounding namespace ID (or built-in `"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`).'
        ),
        count: z
          .number()
          .int()
          .min(1)
          .max(10)
          .optional()
          .describe('Number of recommendations to return (1-10 with API key; clamped to max 3 in keyless demo mode).'),
        explanation_depth: z
          .enum(['brief', 'detailed'])
          .optional()
          .describe('Detail level of written explanations: "brief" for short rationale or "detailed" for full breakdown.'),
        language: z
          .string()
          .optional()
          .describe('BCP-47 or underscore locale code for explanation text, e.g. "en_US" or "pl_PL".'),
        fast: z
          .boolean()
          .optional()
          .describe('Enable low-latency fast inference mode (Ray Fast, 1.8–3.5 s, 1–2 cr; always true in keyless demo mode).'),
        grounding: z
          .union([z.boolean(), z.enum(['off', 'catalog', 'standard', 'deep'])])
          .optional()
          .describe('Opt-in grounding: false (default, +0 cr), "catalog" (+1 cr with catalog_id), "standard"/true (+3 cr, Ray Deep), or "deep" (+10 cr, Ray Deep).'),
      },
    },
    async (args) => {
      if ((!args.preferences || args.preferences.length === 0) && !args.profile?.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide at least one entry in `preferences` or a non-empty `profile` string.',
            },
          ],
        };
      }

      const context: Record<string, unknown> = {};
      if (args.preferences && args.preferences.length > 0) {
        context.preferences = args.preferences;
      }
      populateSharedContext(context, args);

      const options: Record<string, unknown> = {};
      if (args.count !== undefined) options.count = args.count;
      if (args.explanation_depth !== undefined) options.explanation_depth = args.explanation_depth;
      if (args.language !== undefined) options.language = args.language;
      if (args.fast !== undefined) options.fast = args.fast;
      if (args.grounding !== undefined) {
        options.grounding = args.grounding;
      } else if (args.catalog_id?.trim()) {
        options.grounding = 'catalog';
      }

      const payload: Record<string, unknown> = {
        vertical: args.vertical,
        context,
      };
      if (args.items && args.items.length > 0) {
        payload.items = args.items;
      }
      if (args.catalog_id?.trim()) {
        payload.catalog_id = args.catalog_id.trim();
      }
      if (Object.keys(options).length > 0) {
        payload.options = options;
      }

      try {
        const result = await client.recommend(payload);
        return formatApiResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'explain_catalog_item',
    {
      title: 'Explain Fit for a Single Catalog Item',
      description:
        'Evaluate how well one specific product or media title fits a user profile, history, and hard constraints. Returns structured `summary`, `taste_alignment`, `constraint_satisfaction`, `unique_factors`, `potential_concerns`, and optional alternatives via `/v1/explain` (or keyless `/v1/demo/explain`). Latency & credits: Ray Fast (`fast: true`) 1.2–2.5 s (1 cr anon / 2 cr profile / 1 cr linked); Ray Deep (`fast: false`) 4–8 s (2 cr anon / 3 cr profile / 2 cr linked); optional `catalog_id` (+1 cr) grounds fallback alternatives strictly in your catalog. Use `choose_catalog_items` for sub-300ms reranking or `recommend_catalog_items` to rank multiple candidates with written reasons.',
      annotations: READ_ONLY_OPEN_WORLD,
      inputSchema: {
        vertical: z
          .string()
          .min(1)
          .describe('Domain or vertical noun, e.g. "movies", "headphones", "books", "games".'),
        item_name: z.string().min(1).describe('Exact title or product name to evaluate for user fit.'),
        item_type: z
          .string()
          .min(1)
          .describe('Item category label, e.g. "movie", "book", "product", "game", "tv-series".'),
        item_metadata: FlatRecordSchema.optional().describe(
          'Optional structured item attributes such as price, year, specs, or genres.'
        ),
        user_preferences: z
          .array(z.string().min(1))
          .optional()
          .describe('List of structured user taste preferences (provide `user_preferences` or `profile`).'),
        profile: z
          .string()
          .max(4000)
          .optional()
          .describe('Free-text description of the shopper or viewer (max 4,000 chars; provide `profile` or `user_preferences`).'),
        constraints: FlatRecordSchema.optional().describe(
          'Optional hard constraints to check against the item, e.g. budget or content limits.'
        ),
        history: z
          .array(HistoryItemSchema)
          .max(50)
          .optional()
          .describe('Optional list of past items with ratings (max 50 entries) for personal profile verdicts.'),
        history_text: z
          .string()
          .optional()
          .describe('Optional free-text summary of past likes and dislikes.'),
        user_id: UserIdSchema,
        tasteray_profile_token: TasteRayProfileTokenSchema,
        depth: z
          .enum(['brief', 'detailed'])
          .optional()
          .describe('Explanation verbosity: "brief" for quick verdict or "detailed" for full factor analysis.'),
        include_alternatives: z
          .boolean()
          .optional()
          .describe('When true, include alternative title or product suggestions if fit is partial.'),
        language: z
          .string()
          .optional()
          .describe('Locale code for the generated fit explanation, e.g. "en_US" or "pl_PL".'),
        fast: z
          .boolean()
          .optional()
          .describe('Enable low-latency fast inference mode (Ray Fast, 1.2–2.5 s, 1–2 cr; always true in keyless demo mode).'),
        catalog_id: CatalogIdSchema.optional().describe(
          'Optional synced Catalog Grounding namespace ID to ground fallback alternatives strictly in your catalog.'
        ),
        grounding: z
          .union([z.boolean(), z.enum(['off', 'catalog', 'standard', 'deep'])])
          .optional()
          .describe('Opt-in grounding: false (default, +0 cr), "catalog" (+1 cr with catalog_id), "standard"/true (+3 cr, Ray Deep), or "deep" (+10 cr, Ray Deep).'),
      },
    },
    async (args) => {
      if ((!args.user_preferences || args.user_preferences.length === 0) && !args.profile?.trim()) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide at least one entry in `user_preferences` or a non-empty `profile` string.',
            },
          ],
        };
      }

      const context: Record<string, unknown> = {};
      if (args.user_preferences && args.user_preferences.length > 0) {
        context.user_preferences = args.user_preferences;
      }
      populateSharedContext(context, args);

      const options: Record<string, unknown> = {};
      if (args.depth !== undefined) options.depth = args.depth;
      if (args.include_alternatives !== undefined) {
        options.include_alternatives = args.include_alternatives;
      }
      if (args.language !== undefined) options.language = args.language;
      if (args.fast !== undefined) options.fast = args.fast;
      if (args.grounding !== undefined) {
        options.grounding = args.grounding;
      } else if (args.catalog_id?.trim()) {
        options.grounding = 'catalog';
      }

      const payload: Record<string, unknown> = {
        vertical: args.vertical,
        item: {
          name: args.item_name,
          type: args.item_type,
          ...(args.item_metadata ? { metadata: args.item_metadata } : {}),
        },
        context,
      };
      if (args.catalog_id?.trim()) {
        payload.catalog_id = args.catalog_id.trim();
      }
      if (Object.keys(options).length > 0) {
        payload.options = options;
      }

      try {
        const result = await client.explain(payload);
        return formatApiResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'discover_catalog_rows',
    {
      title: 'Generate a Mood Discovery Row Over Your Catalog',
      description:
        'Pick the top matching items from a newline-separated catalog list for a mood, occasion, or theme prompt via keyless `/v1/demo/discover`. Strictly drops any item not present in the submitted list; use `choose_catalog_items` for sub-300ms structured reranking or `recommend_catalog_items` when you want structured metadata, constraints, or cold-start discovery.',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {
        catalog: z
          .string()
          .min(3)
          .describe('Newline-separated list of catalog titles or product names to rank (one item per line).'),
        theme: z
          .string()
          .min(2)
          .describe('Natural-language mood, occasion, or theme prompt used to build the discovery row.'),
      },
    },
    async (args) => {
      try {
        const result = await client.discover({
          catalog: args.catalog,
          theme: args.theme,
        });
        return formatApiResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'list_catalogs',
    {
      title: 'List Synced Catalog Grounding Namespaces',
      description:
        'List all synced Catalog Grounding namespaces owned by your API key plus built-in public demo catalogs (`"demo-games-catalog"`, `"demo-movies-catalog"`, `"demo-electronics-catalog"`) via `GET /v1/catalogs` (0 credits; requires `TASTERAY_API_KEY`).',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {},
    },
    async () => {
      try {
        const result = await client.listCatalogs();
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_catalog',
    {
      title: 'Inspect a Catalog Grounding Namespace',
      description:
        'Inspect one synced Catalog Grounding namespace (SKU count, tier SKU limit, feed URL/format, live stock webhook, last sync time) or a built-in demo catalog via `GET /v1/catalogs/:catalog_id` (0 credits; requires `TASTERAY_API_KEY`).',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {
        catalog_id: CatalogIdSchema.describe(
          'Catalog namespace ID to inspect (e.g. your custom ID or built-in `"demo-games-catalog"`).'
        ),
      },
    },
    async (args) => {
      try {
        const result = await client.getCatalog(args.catalog_id);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'configure_catalog',
    {
      title: 'Create or Update a Catalog Grounding Namespace',
      description:
        'Create or update a synced Catalog Grounding namespace (500 to 1,000,000+ SKUs depending on plan tier) with an optional feed URL (JSON, NDJSON, Shopify `products.json`, or Google Merchant XML) and optional `live_check_url` stock/Buy-Box verification webhook (~180 ms timeout, fail-open) via `POST /v1/catalogs` (0 inference credits; requires `TASTERAY_API_KEY`).',
      annotations: WRITE_IDEMPOTENT_CLOSED_WORLD,
      inputSchema: {
        catalog_id: CatalogIdSchema.describe(
          'Unique catalog namespace ID (2–80 chars: letters, digits, hyphens, underscores).'
        ),
        name: z.string().min(1).max(160).describe('Human-readable storefront or catalog name.'),
        vertical: z
          .string()
          .min(1)
          .max(80)
          .describe('Primary vertical such as "games", "movies", "books", or "electronics".'),
        feed_url: HttpsUrlSchema.optional().describe(
          'Optional public HTTPS URL serving JSON, NDJSON, Shopify products.json, or Google Merchant XML for `sync_catalog`.'
        ),
        feed_format: FeedFormatSchema.optional().describe(
          'Optional feed format hint: "auto" (default), "json", "ndjson", "shopify_json", or "google_merchant_xml".'
        ),
        live_check_url: HttpsUrlSchema.optional().describe(
          'Optional public HTTPS webhook called with recalled item_ids (~180 ms timeout, fail-open) to verify live stock and Buy-Box prices.'
        ),
      },
    },
    async (args) => {
      const payload: Record<string, unknown> = {
        catalog_id: args.catalog_id,
        name: args.name.trim(),
        vertical: args.vertical.trim(),
      };
      if (args.feed_url) payload.feed_url = args.feed_url;
      if (args.feed_format) payload.feed_format = args.feed_format;
      if (args.live_check_url) payload.live_check_url = args.live_check_url;

      try {
        const result = await client.configureCatalog(payload);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'upsert_catalog_items',
    {
      title: 'Batch Upsert or Delete Catalog SKUs',
      description:
        'Incrementally push up to 1,000 SKUs (`items`) and/or remove up to 1,000 SKU IDs (`delete_ids`) in a synced Catalog Grounding namespace via `POST /v1/catalogs/:catalog_id/items` (0 inference credits; requires `TASTERAY_API_KEY`).',
      annotations: WRITE_IDEMPOTENT_CLOSED_WORLD,
      inputSchema: {
        catalog_id: CatalogIdSchema.describe('Target synced catalog namespace ID.'),
        items: z
          .array(CatalogSyncItemSchema)
          .max(1000)
          .optional()
          .describe('Up to 1,000 SKUs to insert or update in this incremental batch.'),
        delete_ids: z
          .array(z.string().min(1))
          .max(1000)
          .optional()
          .describe('Up to 1,000 SKU IDs to delete from the catalog index.'),
      },
    },
    async (args) => {
      const hasItems = Boolean(args.items && args.items.length > 0);
      const hasDeletes = Boolean(args.delete_ids && args.delete_ids.length > 0);
      if (!hasItems && !hasDeletes) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: 'Provide at least one entry in `items` or `delete_ids`.',
            },
          ],
        };
      }

      const payload: Record<string, unknown> = {};
      if (hasItems) payload.items = args.items;
      if (hasDeletes) payload.delete_ids = args.delete_ids;

      try {
        const result = await client.upsertCatalogItems(args.catalog_id, payload);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'sync_catalog',
    {
      title: 'Pull & Sync Catalog from Feed URL',
      description:
        'Pull and index items from a public HTTPS feed (JSON, NDJSON, Shopify `products.json`, or Google Merchant XML) into a Catalog Grounding namespace via `POST /v1/catalogs/:catalog_id/sync` (0 inference credits; requires `TASTERAY_API_KEY`). Uses the namespace `feed_url` unless overridden.',
      annotations: WRITE_IDEMPOTENT_OPEN_WORLD,
      inputSchema: {
        catalog_id: CatalogIdSchema.describe('Target synced catalog namespace ID.'),
        feed_url: HttpsUrlSchema.optional().describe(
          'Optional override public HTTPS feed URL for this pull.'
        ),
        feed_format: FeedFormatSchema.optional().describe(
          'Optional override feed format: "auto", "json", "ndjson", "shopify_json", or "google_merchant_xml".'
        ),
      },
    },
    async (args) => {
      const payload: Record<string, unknown> = {};
      if (args.feed_url) payload.feed_url = args.feed_url;
      if (args.feed_format) payload.feed_format = args.feed_format;

      try {
        const result = await client.syncCatalog(args.catalog_id, payload);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'delete_catalog',
    {
      title: 'Delete a Synced Catalog Grounding Namespace',
      description:
        'Permanently delete a synced Catalog Grounding namespace and all indexed SKUs owned by your API key via `DELETE /v1/catalogs/:catalog_id` (0 credits; requires `TASTERAY_API_KEY`). Built-in demo catalogs cannot be deleted.',
      annotations: DESTRUCTIVE_CLOSED_WORLD,
      inputSchema: {
        catalog_id: CatalogIdSchema.describe('Catalog namespace ID to permanently delete.'),
      },
    },
    async (args) => {
      try {
        const result = await client.deleteCatalog(args.catalog_id);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'record_outcome',
    {
      title: 'Record Conversion, Refund, or Holdout Outcome Event',
      description:
        'Record a server-to-server click, add-to-cart, purchase, refund clawback, media engagement, trial conversion, churn save, or 85/15 randomized holdout event via `POST /v1/outcomes` for CPS/Outcome billing and lift attribution (0 credits; 90-day `order_id` + `event` idempotency; requires `TASTERAY_API_KEY`).',
      annotations: WRITE_IDEMPOTENT_CLOSED_WORLD,
      inputSchema: {
        request_id: z
          .string()
          .trim()
          .min(1)
          .max(128)
          .describe('The `meta.request_id` returned by `/v1/choose`, `/v1/recommend`, or `/v1/explain`.'),
        event: z
          .enum([
            'clicked',
            'add_to_cart',
            'purchased',
            'refunded',
            'engaged_stream',
            'trial_converted',
            'churn_saved',
          ])
          .describe('Outcome event type for CPS, holdout lift, or media retention attribution.'),
        order_id: z
          .string()
          .trim()
          .min(1)
          .max(256)
          .optional()
          .describe(
            'Partner order identifier used for 90-day idempotency deduplication and refund clawbacks. Required for `purchased` and `refunded` events.'
          ),
        attribution_token: z
          .string()
          .trim()
          .min(1)
          .max(512)
          .optional()
          .describe(
            'HMAC-signed `attribution_token` (`tr_attr_*`) returned on the recommendation/result or in `meta.attribution_token`.'
          ),
        item_id: z
          .string()
          .trim()
          .min(1)
          .max(256)
          .optional()
          .describe('Catalog item ID or title that received the user action.'),
        value_usd: z
          .number()
          .nonnegative()
          .max(1_000_000)
          .optional()
          .describe('Net item transaction value in USD (excluding VAT/sales tax and payment surcharges).'),
        currency: z
          .string()
          .trim()
          .length(3)
          .optional()
          .describe('Optional 3-letter ISO 4217 currency code of the original transaction.'),
        holdout_arm: z
          .enum(['treatment', 'control'])
          .optional()
          .describe('Experiment arm for 85/15 randomized holdout incrementality measurement.'),
        key_revealed: z
          .boolean()
          .optional()
          .describe('Optional flag for digital-key marketplaces confirming the activation key was delivered/revealed.'),
        metadata: FlatRecordSchema.optional().describe(
          'Optional structured attributes such as category, placement, or campaign.'
        ),
      },
    },
    async (args) => {
      if ((args.event === 'purchased' || args.event === 'refunded') && !args.order_id) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: '`order_id` is required when `event` is "purchased" or "refunded".',
            },
          ],
        };
      }

      const payload: Record<string, unknown> = {
        request_id: args.request_id,
        event: args.event,
      };
      if (args.order_id !== undefined) payload.order_id = args.order_id;
      if (args.attribution_token !== undefined) payload.attribution_token = args.attribution_token;
      if (args.item_id !== undefined) payload.item_id = args.item_id;
      if (args.value_usd !== undefined) payload.value_usd = args.value_usd;
      if (args.currency !== undefined) payload.currency = args.currency;
      if (args.holdout_arm !== undefined) payload.holdout_arm = args.holdout_arm;
      if (args.key_revealed !== undefined) payload.key_revealed = args.key_revealed;
      if (args.metadata !== undefined) payload.metadata = args.metadata;

      try {
        const result = await client.recordOutcome(payload);
        return formatApiResult(result, true);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'get_api_usage',
    {
      title: 'Check TasteRay Business API Quota & Usage',
      description:
        'Inspect the active TasteRay Business API plan tier, monthly credit allowance (1,000 credits/month and 500 synced SKUs on Free), credit/model/profile breakdown, and outcome attribution rollup via `GET /v1/usage` using `TASTERAY_API_KEY` (0 credits). If called without credentials, returns instructions for creating a free key.',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {},
    },
    async () => {
      try {
        const result = await client.usage();
        return formatApiResult(result);
      } catch (error) {
        return formatErrorResult(error);
      }
    }
  );

  server.registerTool(
    'generate_forme_widget_snippet',
    {
      title: 'Generate TasteRay ForMe PDP Verdict Widget Snippet',
      description:
        'Generate a validated embed snippet for the TasteRay ForMe ("Is this for me?") conversational verdict widget (`https://forme.tasteray.com/widget.js`) in HTML, Shopify Liquid, WooCommerce PHP, or React. Pure deterministic generator with no API key required: $0 Co-branded (no API key required; optional 50/50 affiliate CPS split for 100k+ monthly visit publishers) or 1 cr/session White-Label on Growth ($249/mo), Scale ($799/mo), and Enterprise (zero external TasteRay links, catalog-restricted fallback alternatives).',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {
        title: z.string().min(1).describe('Product or media title displayed inside the ForMe widget header.'),
        medium: z
          .string()
          .min(1)
          .describe(
            'Required non-empty medium label: "product" for physical goods, or "movie", "book", "tv-series", "computer-game", "board-game", "podcast".'
          ),
        description: z
          .string()
          .optional()
          .describe('Product or title synopsis (100+ characters recommended for sharper follow-up questions).'),
        lang: z
          .enum(['en', 'pl'])
          .optional()
          .describe('Widget interface language code: "en" (English) or "pl" (Polish).'),
        year: z
          .string()
          .optional()
          .describe('Optional release year string for media items such as movies, books, or games.'),
        url: HttpsUrlSchema.optional().describe(
          'Optional canonical HTTPS URL of the product or title detail page.'
        ),
        target: z
          .enum(['html', 'shopify', 'shopify-liquid', 'woocommerce', 'woocommerce-php', 'react'])
          .default('html')
          .describe(
            'Output integration target: "html", "shopify" ("shopify-liquid"), "woocommerce" ("woocommerce-php"), or "react".'
          ),
      },
    },
    async (args) => {
      const output = generateForMeSnippet({
        title: args.title,
        medium: args.medium,
        description: args.description,
        lang: args.lang,
        year: args.year,
        url: args.url,
        target: args.target,
      });
      return formatJsonResult(output);
    }
  );

  server.registerResource(
    'tasteray-business-api-docs',
    'tasteray-business://docs/api',
    {
      title: 'TasteRay Business - Recommendation API Reference (Markdown)',
      description: 'Live Markdown API documentation fetched from https://api.tasteray.com/docs.md.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: await client.fetchMarkdownDoc('api'),
        },
      ],
    })
  );

  server.registerResource(
    'tasteray-forme-install-docs',
    'tasteray-business://docs/forme',
    {
      title: 'TasteRay ForMe Widget Installation Reference (Markdown)',
      description: 'Live Markdown installation reference for https://forme.tasteray.com/widget.js.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: await client.fetchMarkdownDoc('forme'),
        },
      ],
    })
  );

  server.registerResource(
    'tasteray-business-ai-assistant-guide',
    'tasteray-business://docs/guide',
    {
      title: 'TasteRay Business - Recommendation API AI Assistant Guide',
      description:
        'Coding-agent integration invariants and smoke tests fetched from https://api.tasteray.com/ai-assistant-guide.md.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: await client.fetchMarkdownDoc('guide'),
        },
      ],
    })
  );

  server.registerResource(
    'tasteray-business-api-skill',
    'tasteray-business://docs/skill',
    {
      title: 'TasteRay Business - Recommendation API Agent Skill (SKILL.md)',
      description: 'Installable Agent Skill fetched from https://api.tasteray.com/SKILL.md.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'text/markdown',
          text: await client.fetchMarkdownDoc('skill'),
        },
      ],
    })
  );

  return server;
}
