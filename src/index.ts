import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createTasteRayBusinessServer } from './server.js';

async function main(): Promise<void> {
  const server = createTasteRayBusinessServer({
    apiKey: process.env.TASTERAY_API_KEY,
    apiBaseUrl: process.env.TASTERAY_API_BASE_URL,
    formeBaseUrl: process.env.TASTERAY_FORME_BASE_URL,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`tasteray-business-mcp fatal error: ${message}\n`);
  process.exit(1);
});
