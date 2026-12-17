import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { resolve } from 'node:path';
import { PACKAGE_VERSION, TasteRayBusinessClient } from '../src/api-client.js';
import { generateForMeSnippet } from '../src/forme-snippet.js';
import { createTasteRayBusinessServer, SERVER_VERSION } from '../src/server.js';

interface RecordedRequest {
  method: string;
  url: string;
  apiKey: string | null;
  userAgent: string | null;
  body: unknown;
}

function createMockFetch(
  responder?: (req: RecordedRequest) => Response
): { fetchImpl: typeof fetch; requests: Array<RecordedRequest> } {
  const requests: Array<RecordedRequest> = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    let body: unknown = undefined;
    if (typeof init?.body === 'string' && init.body.length > 0) {
      body = JSON.parse(init.body);
    }
    const recorded: RecordedRequest = {
      method,
      url,
      apiKey: headers.get('x-api-key'),
      userAgent: headers.get('user-agent'),
      body,
    };
    requests.push(recorded);

    if (responder) {
      return responder(recorded);
    }
    return new Response(JSON.stringify({ ok: true, method, url }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'X-RateLimit-Limit': '60',
        'X-RateLimit-Remaining': '59',
      },
    });
  }) as typeof fetch;

  return { fetchImpl, requests };
}

function firstText(result: unknown): string {
  if (!result || typeof result !== 'object' || !('content' in result)) {
    return '';
  }
  const content = result.content;
  if (!Array.isArray(content) || content.length === 0) {
    return '';
  }
  const block = content[0];
  return block && typeof block === 'object' && 'text' in block && typeof block.text === 'string'
    ? block.text
    : '';
}

describe('generateForMeSnippet', () => {
  test('generates escaped HTML snippet with canonical Co-branded & White-Label pricing notes', () => {
    const result = generateForMeSnippet({
      title: 'Sony WH-1000XM5 "Midnight"',
      medium: 'product',
      description:
        'Wireless ANC over-ear headphones built for long flights, open offices, and studio-grade clarity.',
      lang: 'en',
      target: 'html',
    });

    expect(result.scriptUrl).toBe('https://forme.tasteray.com/widget.js');
    expect(result.snippet).toContain('data-tasteray-feature="for-me"');
    expect(result.snippet).toContain('data-tasteray-title="Sony WH-1000XM5 &quot;Midnight&quot;"');
    expect(result.snippet).toContain('data-tasteray-medium="product"');

    const joinedNotes = result.notes.join(' ');
    expect(joinedNotes).toContain('$0');
    expect(joinedNotes).toContain('50/50 affiliate CPS split');
    expect(joinedNotes).toContain('1 credit / session');
    expect(joinedNotes).toContain('Growth ($249/mo)');
    expect(joinedNotes).toContain('Scale ($799/mo)');
    expect(joinedNotes).not.toContain('1,000 verdict checks');
  });

  test('escapes Liquid braces in Shopify Liquid medium attribute and supports shopify shorthand', () => {
    const result = generateForMeSnippet({
      title: 'Ignored in Liquid template',
      medium: 'product {{ shop.email }}',
      lang: 'pl',
      target: 'shopify',
    });

    expect(result.target).toBe('shopify-liquid');
    expect(result.snippet).toContain('{{ product.title | escape }}');
    expect(result.snippet).toContain('data-tasteray-medium="product &#123;&#123; shop.email &#125;&#125;"');
    expect(result.snippet).toContain('data-tasteray-lang="pl"');
  });

  test('generates WooCommerce PHP snippet for woocommerce-php and woocommerce shorthand', () => {
    const full = generateForMeSnippet({
      title: 'Espresso Grinder',
      medium: 'product',
      target: 'woocommerce-php',
    });
    const shorthand = generateForMeSnippet({
      title: 'Espresso Grinder',
      medium: 'product',
      target: 'woocommerce',
    });

    expect(full.target).toBe('woocommerce-php');
    expect(shorthand.target).toBe('woocommerce-php');
    expect(shorthand.snippet).toBe(full.snippet);
    expect(full.snippet).toContain('woocommerce_after_add_to_cart_button');
    expect(full.snippet).toContain('https://forme.tasteray.com/widget.js');
  });

  test('generates React snippet', () => {
    const result = generateForMeSnippet({
      title: 'Dune',
      medium: 'book',
      year: '1965',
      url: 'https://example.com/books/dune',
      target: 'react',
    });

    expect(result.target).toBe('react');
    expect(result.snippet).toContain('export function TasteRayForMeWidget');
    expect(result.snippet).toContain("year = '1965'");
  });
});

describe('TasteRayBusinessClient', () => {
  test('routes to keyless /v1/demo/recommend when no API key is configured', async () => {
    const { fetchImpl, requests } = createMockFetch(
      () =>
        new Response(JSON.stringify({ recommendations: [], meta: { request_id: 'req_test' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    );

    const client = new TasteRayBusinessClient({ fetchImpl });
    const res = await client.recommend({ vertical: 'movies', context: { preferences: ['noir'] } });

    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe('https://api.tasteray.com/v1/demo/recommend');
    expect(requests[0]?.apiKey).toBeNull();
    expect(requests[0]?.userAgent).toBe(`@tasteray/business-mcp/${PACKAGE_VERSION}`);
    expect(res.mode).toBe('demo');
  });

  test('routes to authenticated /v1/recommend when TASTERAY_API_KEY is configured', async () => {
    const { fetchImpl, requests } = createMockFetch(
      () =>
        new Response(JSON.stringify({ recommendations: [], meta: { request_id: 'req_live' } }), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'X-RateLimit-Limit': '5',
            'X-RateLimit-Remaining': '4',
          },
        })
    );

    const client = new TasteRayBusinessClient({
      apiKey: 'reco_live_testkey',
      fetchImpl,
    });
    const res = await client.recommend({
      vertical: 'books',
      context: { preferences: ['hard sci-fi'] },
    });

    expect(requests[0]?.url).toBe('https://api.tasteray.com/v1/recommend');
    expect(requests[0]?.apiKey).toBe('reco_live_testkey');
    expect(res.mode).toBe('authenticated');
    expect(res.rateLimit.remaining).toBe('4');
  });

  test('routes choose() to /v1/demo/choose without key and /v1/choose with key', async () => {
    const { fetchImpl, requests } = createMockFetch(
      () =>
        new Response(
          JSON.stringify({
            results: [],
            summary: {
              evaluated_count: 0,
              returned_count: 0,
              good_picks_count: 0,
              delight_picks_count: 0,
            },
            meta: { request_id: 'req_choose' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
    );

    const demoClient = new TasteRayBusinessClient({ fetchImpl });
    const liveClient = new TasteRayBusinessClient({ apiKey: 'reco_live_testkey', fetchImpl });

    await demoClient.choose({
      vertical: 'games',
      catalog_id: 'demo-games-catalog',
      context: { preferences: ['roguelite'] },
    });
    await liveClient.choose({
      vertical: 'games',
      catalog_id: 'partner-games',
      context: { preferences: ['roguelite'] },
    });

    expect(requests.map((r) => r.url)).toEqual([
      'https://api.tasteray.com/v1/demo/choose',
      'https://api.tasteray.com/v1/choose',
    ]);
  });

  test('returns 401 MISSING_API_KEY without network calls for authenticated-only methods when key is absent', async () => {
    const { fetchImpl, requests } = createMockFetch();
    const client = new TasteRayBusinessClient({ fetchImpl });

    const results = await Promise.all([
      client.usage(),
      client.listCatalogs(),
      client.getCatalog('store-1'),
      client.configureCatalog({ catalog_id: 'store-1', name: 'Store 1', vertical: 'games' }),
      client.upsertCatalogItems('store-1', { items: [{ id: 'sku-1', name: 'Hades' }] }),
      client.syncCatalog('store-1'),
      client.deleteCatalog('store-1'),
      client.recordOutcome({ request_id: 'req_1', event: 'clicked' }),
    ]);

    expect(requests).toHaveLength(0);
    for (const res of results) {
      expect(res.status).toBe(401);
      expect(res.mode).toBe('demo');
      const serialized = JSON.stringify(res.data);
      expect(serialized).toContain('MISSING_API_KEY');
      expect(serialized).toContain('https://api.tasteray.com/generate-key');
    }
  });

  test('routes all 7 catalog and outcome endpoints with expected HTTP methods, URLs, and auth header', async () => {
    const { fetchImpl, requests } = createMockFetch();
    const client = new TasteRayBusinessClient({ apiKey: 'reco_live_key', fetchImpl });

    await client.listCatalogs();
    await client.getCatalog('my-games-store');
    await client.configureCatalog({
      catalog_id: 'my-games-store',
      name: 'My Games Store',
      vertical: 'games',
      feed_url: 'https://example.com/feed.json',
      feed_format: 'json',
    });
    await client.upsertCatalogItems('my-games-store', {
      items: [{ id: 'sku-1', name: 'Hades', price: 19.99 }],
      delete_ids: ['sku-old'],
    });
    await client.syncCatalog('my-games-store', { feed_format: 'json' });
    await client.deleteCatalog('my-games-store');
    await client.recordOutcome({
      request_id: 'req_123',
      event: 'purchased',
      order_id: 'ord_999',
      value_usd: 19.99,
      currency: 'USD',
    });

    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET https://api.tasteray.com/v1/catalogs',
      'GET https://api.tasteray.com/v1/catalogs/my-games-store',
      'POST https://api.tasteray.com/v1/catalogs',
      'POST https://api.tasteray.com/v1/catalogs/my-games-store/items',
      'POST https://api.tasteray.com/v1/catalogs/my-games-store/sync',
      'DELETE https://api.tasteray.com/v1/catalogs/my-games-store',
      'POST https://api.tasteray.com/v1/outcomes',
    ]);
    for (const req of requests) {
      expect(req.apiKey).toBe('reco_live_key');
    }
  });

  test('fetches all 4 markdown doc targets from canonical URLs', async () => {
    const { fetchImpl, requests } = createMockFetch(
      (req) =>
        new Response(`# Doc from ${req.url}`, {
          status: 200,
          headers: { 'Content-Type': 'text/markdown' },
        })
    );
    const client = new TasteRayBusinessClient({ fetchImpl });

    const api = await client.fetchMarkdownDoc('api');
    const forme = await client.fetchMarkdownDoc('forme');
    const guide = await client.fetchMarkdownDoc('guide');
    const skill = await client.fetchMarkdownDoc('skill');

    expect(api).toBe('# Doc from https://api.tasteray.com/docs.md');
    expect(forme).toBe('# Doc from https://forme.tasteray.com/install.md');
    expect(guide).toBe('# Doc from https://api.tasteray.com/ai-assistant-guide.md');
    expect(skill).toBe('# Doc from https://api.tasteray.com/SKILL.md');
    expect(requests.map((r) => r.url)).toEqual([
      'https://api.tasteray.com/docs.md',
      'https://forme.tasteray.com/install.md',
      'https://api.tasteray.com/ai-assistant-guide.md',
      'https://api.tasteray.com/SKILL.md',
    ]);
  });
});

describe('MCP server tools & resources (in-memory)', () => {
  async function createConnectedPair(apiKey?: string) {
    const { fetchImpl, requests } = createMockFetch((req) => {
      if (req.url.endsWith('.md')) {
        return new Response(`# Markdown for ${req.url}`, {
          status: 200,
          headers: { 'Content-Type': 'text/markdown' },
        });
      }
      return new Response(JSON.stringify({ ok: true, endpoint: req.url, received: req.body }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const server = createTasteRayBusinessServer({ apiKey, fetchImpl });
    const client = new Client({ name: 'in-memory-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    return {
      client,
      server,
      requests,
      close: async () => {
        await client.close();
        await server.close();
      },
    };
  }

  test('forwards user_id and tasteray_profile_token on choose, recommend, and explain (plus history/history_text on explain)', async () => {
    const pair = await createConnectedPair('reco_live_test');
    try {
      await pair.client.callTool({
        name: 'choose_catalog_items',
        arguments: {
          vertical: 'games',
          preferences: ['roguelite'],
          catalog_id: 'demo-games-catalog',
          user_id: 'usr_42',
          tasteray_profile_token: 'tr_prof_abc123',
          custom_checks: [{ id: 'steam_deck', question: 'Runs great on Steam Deck?' }],
        },
      });

      await pair.client.callTool({
        name: 'recommend_catalog_items',
        arguments: {
          vertical: 'movies',
          profile: 'Late-night sci-fi fan',
          catalog_id: 'demo-movies-catalog',
          user_id: 'usr_42',
          tasteray_profile_token: 'tr_prof_abc123',
        },
      });

      await pair.client.callTool({
        name: 'explain_catalog_item',
        arguments: {
          vertical: 'electronics',
          item_name: 'Sony WH-1000XM5',
          item_type: 'headphones',
          user_preferences: ['anc', 'long battery'],
          history: [{ item: 'Bose QC45', rating: 'loved' }],
          history_text: 'Loved Bose QC45, disliked heavy clamping force.',
          user_id: 'usr_42',
          tasteray_profile_token: 'tr_prof_abc123',
          catalog_id: 'demo-electronics-catalog',
        },
      });

      expect(pair.requests).toHaveLength(3);

      const chooseBody = pair.requests[0]?.body as { context: Record<string, unknown> };
      expect(chooseBody.context.user_id).toBe('usr_42');
      expect(chooseBody.context.tasteray_profile_token).toBe('tr_prof_abc123');

      const recommendBody = pair.requests[1]?.body as {
        context: Record<string, unknown>;
        options?: Record<string, unknown>;
      };
      expect(recommendBody.context.user_id).toBe('usr_42');
      expect(recommendBody.context.tasteray_profile_token).toBe('tr_prof_abc123');
      expect(recommendBody.options?.grounding).toBe('catalog');

      const explainBody = pair.requests[2]?.body as {
        context: Record<string, unknown>;
        catalog_id?: string;
        options?: Record<string, unknown>;
      };
      expect(explainBody.context.user_id).toBe('usr_42');
      expect(explainBody.context.tasteray_profile_token).toBe('tr_prof_abc123');
      expect(explainBody.context.history).toEqual([{ item: 'Bose QC45', rating: 'loved' }]);
      expect(explainBody.context.history_text).toBe('Loved Bose QC45, disliked heavy clamping force.');
      expect(explainBody.catalog_id).toBe('demo-electronics-catalog');
      expect(explainBody.options?.grounding).toBe('catalog');
    } finally {
      await pair.close();
    }
  });

  test('enforces custom_checks[].question min length of 5 on choose_catalog_items', async () => {
    const pair = await createConnectedPair('reco_live_test');
    try {
      const invalid = await pair.client.callTool({
        name: 'choose_catalog_items',
        arguments: {
          vertical: 'games',
          preferences: ['roguelite'],
          catalog_id: 'demo-games-catalog',
          custom_checks: [{ id: 'fast', question: 'Fun?' }],
        },
      });
      expect(invalid.isError).toBe(true);
      expect(pair.requests).toHaveLength(0);
    } finally {
      await pair.close();
    }
  });

  test('executes all 7 new catalog & outcome tools when authenticated and validates edge cases', async () => {
    const pair = await createConnectedPair('reco_live_test');
    try {
      const listRes = await pair.client.callTool({ name: 'list_catalogs', arguments: {} });
      expect(listRes.isError).not.toBe(true);

      const getRes = await pair.client.callTool({
        name: 'get_catalog',
        arguments: { catalog_id: 'partner-store' },
      });
      expect(getRes.isError).not.toBe(true);

      const cfgRes = await pair.client.callTool({
        name: 'configure_catalog',
        arguments: {
          catalog_id: 'partner-store',
          name: 'Partner Store',
          vertical: 'games',
          feed_url: 'https://partner.example/feed.json',
          feed_format: 'json',
          live_check_url: 'https://partner.example/live-stock',
        },
      });
      expect(cfgRes.isError).not.toBe(true);

      const emptyUpsert = await pair.client.callTool({
        name: 'upsert_catalog_items',
        arguments: { catalog_id: 'partner-store' },
      });
      expect(emptyUpsert.isError).toBe(true);

      const upsertRes = await pair.client.callTool({
        name: 'upsert_catalog_items',
        arguments: {
          catalog_id: 'partner-store',
          items: [
            {
              id: 'sku-hades',
              name: 'Hades',
              price: 19.99,
              currency: 'USD',
              in_stock: true,
              platform: 'Steam',
              region: 'GLOBAL',
              tags: ['roguelite', 'indie'],
            },
          ],
          delete_ids: ['sku-deprecated'],
        },
      });
      expect(upsertRes.isError).not.toBe(true);

      const syncRes = await pair.client.callTool({
        name: 'sync_catalog',
        arguments: {
          catalog_id: 'partner-store',
          feed_url: 'https://partner.example/products.json',
          feed_format: 'shopify_json',
        },
      });
      expect(syncRes.isError).not.toBe(true);

      const deleteRes = await pair.client.callTool({
        name: 'delete_catalog',
        arguments: { catalog_id: 'partner-store' },
      });
      expect(deleteRes.isError).not.toBe(true);

      const missingOrderOutcome = await pair.client.callTool({
        name: 'record_outcome',
        arguments: {
          request_id: 'req_abc',
          event: 'purchased',
          value_usd: 29.99,
        },
      });
      expect(missingOrderOutcome.isError).toBe(true);

      const outcomeRes = await pair.client.callTool({
        name: 'record_outcome',
        arguments: {
          request_id: 'req_abc',
          event: 'purchased',
          order_id: 'ord_42',
          attribution_token: 'tr_attr_sig123',
          item_id: 'sku-hades',
          value_usd: 19.99,
          currency: 'USD',
          holdout_arm: 'treatment',
          key_revealed: true,
          metadata: { placement: 'pdp-carousel' },
        },
      });
      expect(outcomeRes.isError).not.toBe(true);

      expect(pair.requests.map((r) => `${r.method} ${r.url}`)).toEqual([
        'GET https://api.tasteray.com/v1/catalogs',
        'GET https://api.tasteray.com/v1/catalogs/partner-store',
        'POST https://api.tasteray.com/v1/catalogs',
        'POST https://api.tasteray.com/v1/catalogs/partner-store/items',
        'POST https://api.tasteray.com/v1/catalogs/partner-store/sync',
        'DELETE https://api.tasteray.com/v1/catalogs/partner-store',
        'POST https://api.tasteray.com/v1/outcomes',
      ]);

      expect(pair.requests[6]?.body).toEqual({
        request_id: 'req_abc',
        event: 'purchased',
        order_id: 'ord_42',
        attribution_token: 'tr_attr_sig123',
        item_id: 'sku-hades',
        value_usd: 19.99,
        currency: 'USD',
        holdout_arm: 'treatment',
        key_revealed: true,
        metadata: { placement: 'pdp-carousel' },
      });
    } finally {
      await pair.close();
    }
  });

  test('returns clear MISSING_API_KEY errors for all 7 new tools when TASTERAY_API_KEY is missing', async () => {
    const pair = await createConnectedPair(undefined);
    try {
      const calls = [
        { name: 'list_catalogs', arguments: {} },
        { name: 'get_catalog', arguments: { catalog_id: 'partner-store' } },
        {
          name: 'configure_catalog',
          arguments: { catalog_id: 'partner-store', name: 'Partner Store', vertical: 'games' },
        },
        {
          name: 'upsert_catalog_items',
          arguments: { catalog_id: 'partner-store', items: [{ id: 'sku-1', name: 'Hades' }] },
        },
        { name: 'sync_catalog', arguments: { catalog_id: 'partner-store' } },
        { name: 'delete_catalog', arguments: { catalog_id: 'partner-store' } },
        { name: 'record_outcome', arguments: { request_id: 'req_1', event: 'clicked' } },
      ];

      for (const call of calls) {
        const res = await pair.client.callTool(call);
        expect(res.isError).toBe(true);
        const text = firstText(res);
        expect(text).toContain('MISSING_API_KEY');
        expect(text).toContain('TASTERAY_API_KEY');
        expect(text).toContain('https://api.tasteray.com/generate-key');
      }
      expect(pair.requests).toHaveLength(0);
    } finally {
      await pair.close();
    }
  });

  test('reads all 4 MCP documentation resources', async () => {
    const pair = await createConnectedPair(undefined);
    try {
      const expected: Array<[string, string]> = [
        ['tasteray-business://docs/api', 'https://api.tasteray.com/docs.md'],
        ['tasteray-business://docs/forme', 'https://forme.tasteray.com/install.md'],
        ['tasteray-business://docs/guide', 'https://api.tasteray.com/ai-assistant-guide.md'],
        ['tasteray-business://docs/skill', 'https://api.tasteray.com/SKILL.md'],
      ];

      for (const [uri, expectedSourceUrl] of expected) {
        const read = await pair.client.readResource({ uri });
        const content = read.contents[0];
        expect(content && 'text' in content ? content.text : '').toContain(expectedSourceUrl);
      }
    } finally {
      await pair.close();
    }
  });
});

describe('compiled dist/index.js stdio MCP server', () => {
  test('lists all 13 tools, 4 resources, v0.4.0 metadata, and executes generate_forme_widget_snippet over stdio', async () => {
    const distPath = resolve(import.meta.dir, '../dist/index.js');
    const transport = new StdioClientTransport({
      command: 'node',
      args: [distPath],
      env: { ...process.env, TASTERAY_API_KEY: '' },
    });
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    try {
      await client.connect(transport);
      expect(client.getServerVersion()?.version).toBe(SERVER_VERSION);
      expect(SERVER_VERSION).toBe('0.4.0');
      expect(client.getInstructions()).toContain('Do not use');

      const tools = await client.listTools();
      const toolNames = tools.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        'choose_catalog_items',
        'configure_catalog',
        'delete_catalog',
        'discover_catalog_rows',
        'explain_catalog_item',
        'generate_forme_widget_snippet',
        'get_api_usage',
        'get_catalog',
        'list_catalogs',
        'recommend_catalog_items',
        'record_outcome',
        'sync_catalog',
        'upsert_catalog_items',
      ]);

      const expectedAnnotations: Record<
        string,
        {
          readOnlyHint: boolean;
          destructiveHint: boolean;
          idempotentHint: boolean;
          openWorldHint: boolean;
        }
      > = {
        choose_catalog_items: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        recommend_catalog_items: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        explain_catalog_item: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        discover_catalog_rows: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        list_catalogs: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        get_catalog: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        configure_catalog: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        upsert_catalog_items: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        sync_catalog: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: true,
        },
        delete_catalog: {
          readOnlyHint: false,
          destructiveHint: true,
          idempotentHint: true,
          openWorldHint: false,
        },
        record_outcome: {
          readOnlyHint: false,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        get_api_usage: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        generate_forme_widget_snippet: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      };

      for (const tool of tools.tools) {
        expect(tool.annotations).toEqual(expectedAnnotations[tool.name]);
      }

      const usageTool = tools.tools.find((t) => t.name === 'get_api_usage');
      expect(usageTool?.description).toContain('monthly credit allowance');
      expect(usageTool?.description).toContain('1,000 credits/month');
      expect(usageTool?.description).toContain('500 synced SKUs');
      expect(usageTool?.description).not.toContain('monthly request allowance');

      const chooseTool = tools.tools.find((t) => t.name === 'choose_catalog_items');
      for (const flag of [
        'too_expensive',
        'too_long',
        'too_intense',
        'too_complex',
        'style_mismatch',
        'constraint_conflict',
      ]) {
        expect(chooseTool?.description).toContain(flag);
      }
      for (const demoCatalog of [
        'demo-games-catalog',
        'demo-movies-catalog',
        'demo-electronics-catalog',
      ]) {
        expect(chooseTool?.description).toContain(demoCatalog);
      }

      const explainTool = tools.tools.find((t) => t.name === 'explain_catalog_item');
      expect(explainTool?.description).toContain('choose_catalog_items');
      expect(explainTool?.description).toContain('recommend_catalog_items');

      const resources = await client.listResources();
      expect(resources.resources.map((r) => r.uri).sort()).toEqual([
        'tasteray-business://docs/api',
        'tasteray-business://docs/forme',
        'tasteray-business://docs/guide',
        'tasteray-business://docs/skill',
      ]);

      const call = await client.callTool({
        name: 'generate_forme_widget_snippet',
        arguments: {
          title: 'Fellow Ode Gen 2 Coffee Grinder',
          medium: 'product {{test}}',
          description:
            'Flat-burr home coffee grinder designed for pour-over, AeroPress, and cold brew with anti-static ionizer.',
          target: 'shopify',
        },
      });
      const text = firstText(call);
      expect(text).toContain('forme.tasteray.com/widget.js');
      expect(text).toContain('&#123;&#123;test&#125;&#125;');
      expect(text).toContain('Growth ($249/mo)');
      expect(text).not.toContain('1,000 verdict checks');

      if (process.env.TASTERAY_LIVE_TEST === '1') {
        const liveCall = await client.callTool({
          name: 'recommend_catalog_items',
          arguments: {
            vertical: 'books',
            preferences: ['hard sci-fi', 'problem solving', 'optimistic tone'],
            items: [
              {
                id: 'bk-1',
                name: 'Project Hail Mary',
                description: 'Lone astronaut solving an extinction-level mystery with science.',
              },
              {
                id: 'bk-2',
                name: 'Blood Meridian',
                description: 'Bleak violent anti-western across the US-Mexico border.',
              },
              {
                id: 'bk-3',
                name: 'The Martian',
                description: 'Stranded botanist engineers survival on Mars.',
              },
            ],
            count: 2,
          },
        });
        const liveText = firstText(liveCall);
        expect(liveCall.isError).not.toBe(true);
        expect(liveText).toContain('recommendations');
        expect(liveText).toContain('why_match');
      }
    } finally {
      await client.close();
    }
  }, 45_000);
});
