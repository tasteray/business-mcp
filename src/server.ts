import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { TasteRayApiError, TasteRayBusinessClient } from './api-client.js';
import type { TasteRayClientConfig } from './api-client.js';
import { generateForMeSnippet } from './forme-snippet.js';

export const SERVER_NAME = 'tasteray-business-mcp';
export const SERVER_TITLE = 'TasteRay Business - Recommendation API & ForMe MCP Server';
export const SERVER_VERSION = '0.1.0';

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
  metadata: FlatRecordSchema.optional(),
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

  const server = new McpServer({
    name: SERVER_NAME,
    title: SERVER_TITLE,
    version: SERVER_VERSION,
  });

  server.registerTool(
    'recommend_catalog_items',
    {
      title: 'Recommend or Rank Catalog Items',
      description:
        'Calls TasteRay Business - Recommendation API (POST /v1/recommend with TASTERAY_API_KEY, or keyless POST /v1/demo/recommend without a key). Ranks supplied candidate catalog items or generates cold-start recommendations for any vertical, each with a written explanation (why_match, key_factors, potential_concerns) and confidence score.',
      inputSchema: {
        vertical: z
          .string()
          .min(1)
          .describe('Domain/vertical noun, e.g. "movies", "books", "games", "headphones", "coffee", "travel".'),
        preferences: z
          .array(z.string().min(1))
          .optional()
          .describe('Structured taste/feature preferences (provide preferences or profile).'),
        profile: z
          .string()
          .optional()
          .describe('Free-text description of the buyer, viewer, or context.'),
        constraints: FlatRecordSchema.optional().describe(
          'Hard constraints, e.g. {"max_price": 200, "runtime_max": 120, "avoid": ["gore"]}.'
        ),
        history: z.array(HistoryItemSchema).optional().describe('Optional structured past likes/dislikes.'),
        history_text: z.string().optional().describe('Optional free-text past likes/dislikes.'),
        items: z
          .array(CatalogItemSchema)
          .optional()
          .describe(
            'Optional candidate catalog items to rank. When provided, TasteRay ranks only items from your catalog.'
          ),
        count: z
          .number()
          .int()
          .min(1)
          .max(10)
          .optional()
          .describe('Number of recommendations (1-10 with key; clamped to max 3 in keyless demo mode).'),
        explanation_depth: z.enum(['brief', 'detailed']).optional(),
        language: z.string().optional().describe('Locale code, e.g. "en_US", "pl_PL".'),
        fast: z.boolean().optional().describe('Use fast inference mode (always true in demo mode).'),
        grounding: z.boolean().optional().describe('Enable web grounding (always false in demo mode).'),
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
        'Calls TasteRay Business - Recommendation API (POST /v1/explain with TASTERAY_API_KEY, or keyless POST /v1/demo/explain). Returns a deep explanation (summary, taste_alignment, constraint_satisfaction, unique_factors, potential_concerns, alternatives) for why one specific item does or does not fit a buyer or viewer.',
      inputSchema: {
        vertical: z.string().min(1).describe('Domain/vertical noun, e.g. "movies", "headphones", "books".'),
        item_name: z.string().min(1).describe('Item or product title to evaluate.'),
        item_type: z.string().min(1).describe('Item type, e.g. "movie", "book", "product", "game".'),
        item_metadata: FlatRecordSchema.optional().describe('Optional item attributes (price, year, specs, genres).'),
        user_preferences: z
          .array(z.string().min(1))
          .optional()
          .describe('Structured user preferences (provide user_preferences or profile).'),
        profile: z.string().optional().describe('Free-text description of the user or shopper.'),
        constraints: FlatRecordSchema.optional().describe('Optional constraints to check against.'),
        depth: z.enum(['brief', 'detailed']).optional(),
        include_alternatives: z.boolean().optional(),
        language: z.string().optional(),
        fast: z.boolean().optional(),
        grounding: z.boolean().optional(),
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
        'Calls keyless POST /v1/demo/discover to pick the top matching titles from a newline-separated catalog list for a mood or thematic prompt, dropping any item not present in the submitted catalog.',
      inputSchema: {
        catalog: z
          .string()
          .min(3)
          .describe('Newline-separated list of titles or catalog items to rank (one item per line).'),
        theme: z
          .string()
          .min(2)
          .describe('Natural-language mood, occasion, or theme prompt for the discovery row.'),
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
        'Calls GET /v1/usage using TASTERAY_API_KEY to inspect the active tier, monthly request allowance, and current usage. Returns free-key signup instructions if TASTERAY_API_KEY is not configured.',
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
        'Generates a validated, copy-pasteable embed snippet for TasteRay ForMe (https://forme.tasteray.com/widget.js) — an "Is this for me?" conversational verdict widget for product and title pages (HTML, Shopify Liquid, WooCommerce PHP, or React). Free up to 1,000 checks/domain/month.',
      inputSchema: {
        title: z.string().min(1).describe('Product or title name shown to the widget.'),
        medium: z
          .string()
          .min(1)
          .describe(
            'Required non-empty medium label: "product" for physical e-commerce goods, or "book", "movie", "tv-series", "computer-game", "board-game", "podcast", etc.'
          ),
        description: z
          .string()
          .optional()
          .describe('Product or item description (100+ characters recommended for sharpest follow-up questions).'),
        lang: z.enum(['en', 'pl']).optional().describe('Widget UI language ("en" or "pl").'),
        year: z.string().optional().describe('Optional release year for media items.'),
        url: z.string().url().optional().describe('Optional canonical product/title page URL.'),
        target: z
          .enum(['html', 'shopify-liquid', 'woocommerce-php', 'react'])
          .default('html')
          .describe('Target integration format.'),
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
