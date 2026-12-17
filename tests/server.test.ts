import { describe, expect, test } from 'bun:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resolve } from 'node:path';
import { TasteRayBusinessClient } from '../src/api-client.js';
import { generateForMeSnippet } from '../src/forme-snippet.js';

describe('generateForMeSnippet', () => {
  test('generates escaped HTML snippet with required attributes', () => {
    const result = generateForMeSnippet({
      title: 'Sony WH-1000XM5 "Midnight"',
      medium: 'product',
      description: 'Wireless ANC over-ear headphones built for long flights, open offices, and studio-grade clarity.',
      lang: 'en',
      target: 'html',
    });

    expect(result.scriptUrl).toBe('https://forme.tasteray.com/widget.js');
    expect(result.snippet).toContain('data-tasteray-feature="for-me"');
    expect(result.snippet).toContain('data-tasteray-title="Sony WH-1000XM5 &quot;Midnight&quot;"');
    expect(result.snippet).toContain('data-tasteray-medium="product"');
  });

  test('generates Shopify Liquid snippet', () => {
    const result = generateForMeSnippet({
      title: 'Ignored in Liquid template',
      medium: 'product',
      lang: 'pl',
      target: 'shopify-liquid',
    });

    expect(result.snippet).toContain('{{ product.title | escape }}');
    expect(result.snippet).toContain('data-tasteray-lang="pl"');
  });

  test('generates WooCommerce PHP snippet', () => {
    const result = generateForMeSnippet({
      title: 'Espresso Grinder',
      medium: 'product',
      target: 'woocommerce-php',
    });

    expect(result.snippet).toContain('woocommerce_after_add_to_cart_button');
    expect(result.snippet).toContain('https://forme.tasteray.com/widget.js');
  });
});

describe('TasteRayBusinessClient', () => {
  test('routes to keyless /v1/demo/recommend when no API key is configured', async () => {
    let seenUrl = '';
    let seenKey: string | null = null;
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      const headers = new Headers(init?.headers);
      seenKey = headers.get('x-api-key');
      return new Response(JSON.stringify({ recommendations: [], meta: { request_id: 'req_test' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const client = new TasteRayBusinessClient({ fetchImpl: mockFetch });
    const res = await client.recommend({ vertical: 'movies', context: { preferences: ['noir'] } });

    expect(seenUrl).toBe('https://api.tasteray.com/v1/demo/recommend');
    expect(seenKey).toBeNull();
    expect(res.mode).toBe('demo');
  });

  test('routes to authenticated /v1/recommend when TASTERAY_API_KEY is configured', async () => {
    const captured: { url: string; key: string | null } = { url: '', key: null };
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      captured.url = String(input);
      const headers = new Headers(init?.headers);
      captured.key = headers.get('x-api-key');
      return new Response(JSON.stringify({ recommendations: [], meta: { request_id: 'req_live' } }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'X-RateLimit-Limit': '5',
          'X-RateLimit-Remaining': '4',
        },
      });
    }) as typeof fetch;

    const client = new TasteRayBusinessClient({
      apiKey: 'reco_live_testkey',
      fetchImpl: mockFetch,
    });
    const res = await client.recommend({ vertical: 'books', context: { preferences: ['hard sci-fi'] } });

    expect(captured.url).toBe('https://api.tasteray.com/v1/recommend');
    expect(captured.key).toBe('reco_live_testkey');
    expect(res.mode).toBe('authenticated');
    expect(res.rateLimit.remaining).toBe('4');
  });

  test('routes choose() to /v1/demo/choose without key and /v1/choose with key', async () => {
    const seenUrls: Array<string> = [];
    const mockFetch = (async (input: RequestInfo | URL) => {
      seenUrls.push(String(input));
      return new Response(
        JSON.stringify({
          results: [],
          summary: { evaluated_count: 0, returned_count: 0, good_picks_count: 0, delight_picks_count: 0 },
          meta: { request_id: 'req_choose' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    const demoClient = new TasteRayBusinessClient({ fetchImpl: mockFetch });
    const liveClient = new TasteRayBusinessClient({ apiKey: 'reco_live_testkey', fetchImpl: mockFetch });

    await demoClient.choose({ vertical: 'games', catalog_id: 'demo-games-catalog', context: { preferences: ['roguelite'] } });
    await liveClient.choose({ vertical: 'games', catalog_id: 'partner-games', context: { preferences: ['roguelite'] } });

    expect(seenUrls).toEqual([
      'https://api.tasteray.com/v1/demo/choose',
      'https://api.tasteray.com/v1/choose',
    ]);
  });

  test('returns helpful instructions on usage() without API key', async () => {
    const client = new TasteRayBusinessClient();
    const res = await client.usage();
    expect(res.status).toBe(401);
    expect(JSON.stringify(res.data)).toContain('https://api.tasteray.com/generate-key');
  });
});

describe('compiled dist/index.js stdio MCP server', () => {
  test('lists all 6 tools, 2 resources, and executes generate_forme_widget_snippet over stdio', async () => {
    const distPath = resolve(import.meta.dir, '../dist/index.js');
    const transport = new StdioClientTransport({
      command: 'node',
      args: [distPath],
      env: { ...process.env, TASTERAY_API_KEY: '' },
    });
    const client = new Client({ name: 'test-client', version: '1.0.0' });

    try {
      await client.connect(transport);
      expect(client.getInstructions()).toContain('Do not use');
      const tools = await client.listTools();
      const toolNames = tools.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        'choose_catalog_items',
        'discover_catalog_rows',
        'explain_catalog_item',
        'generate_forme_widget_snippet',
        'get_api_usage',
        'recommend_catalog_items',
      ]);
      const openWorld = new Set(['recommend_catalog_items', 'explain_catalog_item']);
      for (const t of tools.tools) {
        expect(t.annotations).toEqual({
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: openWorld.has(t.name),
        });
      }

      const resources = await client.listResources();
      expect(resources.resources.map((r) => r.uri).sort()).toEqual([
        'tasteray-business://docs/api',
        'tasteray-business://docs/forme',
      ]);

      const call = await client.callTool({
        name: 'generate_forme_widget_snippet',
        arguments: {
          title: 'Fellow Ode Gen 2 Coffee Grinder',
          medium: 'product',
          description:
            'Flat-burr home coffee grinder designed for pour-over, AeroPress, and cold brew with anti-static ionizer.',
          target: 'shopify-liquid',
        },
      });
      const textBlock = Array.isArray(call.content) ? call.content[0] : undefined;
      expect(textBlock && 'text' in textBlock ? textBlock.text : '').toContain('forme.tasteray.com/widget.js');

      if (process.env.TASTERAY_LIVE_TEST === '1') {
        const liveCall = await client.callTool({
          name: 'recommend_catalog_items',
          arguments: {
            vertical: 'books',
            preferences: ['hard sci-fi', 'problem solving', 'optimistic tone'],
            items: [
              { id: 'bk-1', name: 'Project Hail Mary', description: 'Lone astronaut solving an extinction-level mystery with science.' },
              { id: 'bk-2', name: 'Blood Meridian', description: 'Bleak violent anti-western across the US-Mexico border.' },
              { id: 'bk-3', name: 'The Martian', description: 'Stranded botanist engineers survival on Mars.' },
            ],
            count: 2,
          },
        });
        const liveText =
          Array.isArray(liveCall.content) && liveCall.content[0] && 'text' in liveCall.content[0]
            ? liveCall.content[0].text
            : '';
        expect(liveCall.isError).not.toBe(true);
        expect(liveText).toContain('recommendations');
        expect(liveText).toContain('why_match');
      }
    } finally {
      await client.close();
    }
  }, 45_000);
});
