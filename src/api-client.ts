export const DEFAULT_API_BASE_URL = 'https://api.tasteray.com';
export const DEFAULT_FORME_BASE_URL = 'https://forme.tasteray.com';

export interface TasteRayClientConfig {
  apiKey?: string;
  apiBaseUrl?: string;
  formeBaseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface ApiResult {
  endpoint: string;
  mode: 'authenticated' | 'demo';
  status: number;
  rateLimit: {
    limit: string | null;
    remaining: string | null;
    resetMs: string | null;
    retryAfter: string | null;
  };
  data: unknown;
}

export class TasteRayApiError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly body: unknown;

  constructor(message: string, status: number, endpoint: string, body: unknown) {
    super(message);
    this.name = 'TasteRayApiError';
    this.status = status;
    this.endpoint = endpoint;
    this.body = body;
  }
}

export class TasteRayBusinessClient {
  private readonly apiKey: string | undefined;
  private readonly apiBaseUrl: string;
  private readonly formeBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(config: TasteRayClientConfig = {}) {
    const trimmedKey = config.apiKey?.trim();
    this.apiKey = trimmedKey && trimmedKey.length > 0 ? trimmedKey : undefined;
    this.apiBaseUrl = (config.apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, '');
    this.formeBaseUrl = (config.formeBaseUrl ?? DEFAULT_FORME_BASE_URL).replace(/\/+$/, '');
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.timeoutMs = config.timeoutMs ?? 45_000;
  }

  get hasApiKey(): boolean {
    return this.apiKey !== undefined;
  }

  async choose(payload: Record<string, unknown>): Promise<ApiResult> {
    const mode = this.hasApiKey ? 'authenticated' : 'demo';
    const path = mode === 'authenticated' ? '/v1/choose' : '/v1/demo/choose';
    return this.requestJson('POST', path, mode, payload);
  }

  async recommend(payload: Record<string, unknown>): Promise<ApiResult> {
    const mode = this.hasApiKey ? 'authenticated' : 'demo';
    const path = mode === 'authenticated' ? '/v1/recommend' : '/v1/demo/recommend';
    return this.requestJson('POST', path, mode, payload);
  }

  async explain(payload: Record<string, unknown>): Promise<ApiResult> {
    const mode = this.hasApiKey ? 'authenticated' : 'demo';
    const path = mode === 'authenticated' ? '/v1/explain' : '/v1/demo/explain';
    return this.requestJson('POST', path, mode, payload);
  }

  async discover(payload: { catalog: string; theme: string }): Promise<ApiResult> {
    return this.requestJson('POST', '/v1/demo/discover', 'demo', payload);
  }

  async usage(): Promise<ApiResult> {
    if (!this.apiKey) {
      return {
        endpoint: `${this.apiBaseUrl}/v1/usage`,
        mode: 'demo',
        status: 401,
        rateLimit: { limit: null, remaining: null, resetMs: null, retryAfter: null },
        data: {
          error: {
            code: 'MISSING_API_KEY',
            message: 'TASTERAY_API_KEY is not set in the MCP server environment.',
            suggestion:
              'Generate a free TasteRay Business - Recommendation API key (1,000 credits/month, 500 synced SKUs) at https://api.tasteray.com/generate-key and set TASTERAY_API_KEY in your MCP client config. Keyless demo calls work without a key on choose_catalog_items, recommend_catalog_items, explain_catalog_item, and discover_catalog_rows.',
          },
        },
      };
    }
    return this.requestJson('GET', '/v1/usage', 'authenticated');
  }

  async fetchMarkdownDoc(target: 'api' | 'forme'): Promise<string> {
    const urls =
      target === 'api'
        ? [`${this.apiBaseUrl}/docs.md`, `${this.apiBaseUrl}/ai-assistant-guide.md`]
        : [`${this.formeBaseUrl}/install.md`, `${this.formeBaseUrl}/llms.txt`];

    for (const url of urls) {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'text/markdown, text/plain;q=0.9' },
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);

      if (response?.ok) {
        return response.text();
      }
    }

    return target === 'api'
      ? 'TasteRay Business - Recommendation API docs: https://api.tasteray.com/docs (Markdown: https://api.tasteray.com/docs.md)'
      : 'TasteRay ForMe widget install docs: https://forme.tasteray.com/install (llms.txt: https://forme.tasteray.com/llms.txt)';
  }

  private async requestJson(
    method: 'GET' | 'POST',
    path: string,
    mode: 'authenticated' | 'demo',
    body?: Record<string, unknown>
  ): Promise<ApiResult> {
    const endpoint = `${this.apiBaseUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': '@tasteray/business-mcp/0.3.0',
    };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (mode === 'authenticated' && this.apiKey) {
      headers['X-API-Key'] = this.apiKey;
    }

    const response = await this.fetchImpl(endpoint, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const rawText = await response.text();
    let parsed: unknown = rawText;
    try {
      parsed = rawText.length > 0 ? JSON.parse(rawText) : {};
    } catch {
      parsed = { raw: rawText };
    }

    if (!response.ok) {
      throw new TasteRayApiError(
        `TasteRay API returned HTTP ${response.status} for ${method} ${path}`,
        response.status,
        endpoint,
        parsed
      );
    }

    return {
      endpoint,
      mode,
      status: response.status,
      rateLimit: {
        limit: response.headers.get('x-ratelimit-limit'),
        remaining: response.headers.get('x-ratelimit-remaining'),
        resetMs: response.headers.get('x-ratelimit-reset'),
        retryAfter: response.headers.get('retry-after'),
      },
      data: parsed,
    };
  }
}
