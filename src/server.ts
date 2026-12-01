import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TasteRayApiError, TasteRayBusinessClient } from './api-client.js';
import type { TasteRayClientConfig } from './api-client.js';
import { generateForMeSnippet } from './forme-snippet.js';

export const SERVER_NAME = 'tasteray-business-mcp';
export const SERVER_TITLE = 'TasteRay Business - Recommendation API & ForMe MCP Server';
export const SERVER_VERSION = '0.2.0';

export const SERVER_INSTRUCTIONS = [
  'TasteRay Business - Recommendation API MCP server (https://api.tasteray.com/mcp): ranks candidate catalog items or generates cold-start picks with written explanations (why_match, key_factors, potential_concerns), evaluates single-item fit, builds mood discovery rows strictly from a supplied catalog, checks API quota, and generates TasteRay ForMe PDP verdict widget embed snippets.',
  'Use when a shopper, viewer, or developer asks to rank products/movies/books/games by taste and constraints, explain whether one specific item fits a profile, curate a themed catalog shelf, or embed the ForMe widget. Call `recommend_catalog_items` for multi-item ranking, `explain_catalog_item` for a single item, `discover_catalog_rows` for strict catalog-only mood shelves, and `generate_forme_widget_snippet` for embed code.',
  'Do not use to place e-commerce orders, mutate inventory, process payments, or stream media files. Set `TASTERAY_API_KEY` for authenticated `/v1/*` endpoints (up to 10 returned recommendations), or omit auth for free keyless `/v1/demo/*` calls (clamped to 3 returned recommendations).',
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

const HistoryItemSchema = z.object({
  item: z.string().min(1).describe('Previously consumed or purchased item name.'),
  rating: z.string().min(1).describe('Flexible rating, e.g. "loved", "5 stars", "skipped".'),
  metadata: FlatRecordSchema.optional().describe(
    'Optional structured attributes for the past item (price, year, genre, brand, tags).'
  ),
});

function formatJsonResult(payload: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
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
    'recommend_catalog_items',
    {
      title: 'Recommend or Rank Catalog Items',
      description:
        'Rank candidate catalog items or generate cold-start recommendations for any vertical (movies, books, games, products, travel), returning written fit explanations (`why_match`, `key_factors`, `potential_concerns`) and confidence scores. Uses authenticated `/v1/recommend` with an API key or keyless `/v1/demo/recommend` (max 3 returned recommendations) without one; use `explain_catalog_item` to evaluate a single item instead.',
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
          .optional()
          .describe('Free-text description of the buyer, viewer, or context (provide `profile` or `preferences`).'),
        constraints: FlatRecordSchema.optional().describe(
          'Hard filter constraints as key-value pairs, e.g. {"max_price": 200, "avoid": ["gore"]}.'
        ),
        history: z
          .array(HistoryItemSchema)
          .optional()
          .describe('Optional list of past items with ratings (max 50 entries) to personalize ranking.'),
        history_text: z
          .string()
          .optional()
          .describe('Optional free-text summary of past likes and dislikes when structured history is unavailable.'),
        items: z
          .array(CatalogItemSchema)
          .optional()
          .describe(
            'Optional candidate catalog items to rank; when supplied, TasteRay ranks only items from this list.'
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
          .describe('Enable low-latency fast inference mode (always true in keyless demo mode).'),
        grounding: z
          .boolean()
          .optional()
          .describe('Enable live web grounding for fresher catalog facts (requires API key; always false in demo mode).'),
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
      if (args.profile?.trim()) {
        context.profile = args.profile.trim();
      }
      if (args.constraints) {
        context.constraints = args.constraints;
      }
      if (args.history && args.history.length > 0) {
        context.history = args.history;
      }
      if (args.history_text?.trim()) {
        context.history_text = args.history_text.trim();
      }

      const options: Record<string, unknown> = {};
      if (args.count !== undefined) options.count = args.count;
      if (args.explanation_depth !== undefined) options.explanation_depth = args.explanation_depth;
      if (args.language !== undefined) options.language = args.language;
      if (args.fast !== undefined) options.fast = args.fast;
      if (args.grounding !== undefined) options.grounding = args.grounding;

      const payload: Record<string, unknown> = {
        vertical: args.vertical,
        context,
      };
      if (args.items && args.items.length > 0) {
        payload.items = args.items;
      }
      if (Object.keys(options).length > 0) {
        payload.options = options;
      }

      try {
        const result = await client.recommend(payload);
        return formatJsonResult(result);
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
        'Evaluate how well one specific product or media title fits a user profile and hard constraints. Returns structured `summary`, `taste_alignment`, `constraint_satisfaction`, `unique_factors`, `potential_concerns`, and optional alternatives via `/v1/explain` (or keyless `/v1/demo/explain`). Use `recommend_catalog_items` to rank multiple candidates.',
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
          .optional()
          .describe('Free-text description of the shopper or viewer (provide `profile` or `user_preferences`).'),
        constraints: FlatRecordSchema.optional().describe(
          'Optional hard constraints to check against the item, e.g. budget or content limits.'
        ),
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
          .describe('Enable low-latency fast inference mode (always true in keyless demo mode).'),
        grounding: z
          .boolean()
          .optional()
          .describe('Enable live web grounding for up-to-date specs or reviews (always false in demo mode).'),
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
      if (args.profile?.trim()) {
        context.profile = args.profile.trim();
      }
      if (args.constraints) {
        context.constraints = args.constraints;
      }

      const options: Record<string, unknown> = {};
      if (args.depth !== undefined) options.depth = args.depth;
      if (args.include_alternatives !== undefined) {
        options.include_alternatives = args.include_alternatives;
      }
      if (args.language !== undefined) options.language = args.language;
      if (args.fast !== undefined) options.fast = args.fast;
      if (args.grounding !== undefined) options.grounding = args.grounding;

      const payload: Record<string, unknown> = {
        vertical: args.vertical,
        item: {
          name: args.item_name,
          type: args.item_type,
          ...(args.item_metadata ? { metadata: args.item_metadata } : {}),
        },
        context,
      };
      if (Object.keys(options).length > 0) {
        payload.options = options;
      }

      try {
        const result = await client.explain(payload);
        return formatJsonResult(result);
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
        'Pick the top matching items from a newline-separated catalog list for a mood, occasion, or theme prompt via keyless `/v1/demo/discover`. Strictly drops any item not present in the submitted list; use `recommend_catalog_items` when you want structured metadata, constraints, or cold-start discovery.',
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
        return formatJsonResult(result);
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
        'Inspect the active TasteRay Business API plan tier, monthly request allowance, and remaining usage via `GET /v1/usage` using `TASTERAY_API_KEY`. If called without credentials, returns instructions for creating a free 1,000 requests/month API key.',
      annotations: READ_ONLY_CLOSED_WORLD,
      inputSchema: {},
    },
    async () => {
      try {
        const result = await client.usage();
        return formatJsonResult(result);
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
        'Generate a validated embed snippet for the TasteRay ForMe ("Is this for me?") conversational verdict widget (`https://forme.tasteray.com/widget.js`) in HTML, Shopify Liquid, WooCommerce PHP, or React. Pure deterministic generator with no API key required; free up to 1,000 checks/domain/month.',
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
        url: z
          .string()
          .url()
          .refine((value) => new URL(value).protocol === 'https:', 'Must be an HTTPS URL.')
          .optional()
          .describe('Optional canonical HTTPS URL of the product or title detail page.'),
        target: z
          .enum(['html', 'shopify-liquid', 'woocommerce-php', 'react'])
          .default('html')
          .describe(
            'Output integration target: "html", "shopify-liquid", "woocommerce-php", or "react".'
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

  return server;
}
