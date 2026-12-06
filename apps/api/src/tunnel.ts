import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export interface SmeeTunnelConfig {
  proxyUrl: string;
  targetUrl: string;
}

/**
 * Validates and builds the smee-client source and target URLs from environment variables.
 */
export function resolveTunnelConfig(env: NodeJS.ProcessEnv = process.env): SmeeTunnelConfig {
  const proxyUrl = env.WEBHOOK_PROXY_URL?.trim();
  if (!proxyUrl) {
    throw new Error('WEBHOOK_PROXY_URL environment variable is required and must not be empty.');
  }

  let parsedProxy: URL;
  try {
    parsedProxy = new URL(proxyUrl);
  } catch {
    throw new Error('WEBHOOK_PROXY_URL must be a valid URL.');
  }

  if (parsedProxy.protocol !== 'https:' && parsedProxy.protocol !== 'http:') {
    throw new Error('WEBHOOK_PROXY_URL must use http or https protocol.');
  }

  const rawPort = env.API_PORT?.trim() || '3001';
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('API_PORT must be an integer between 1 and 65535.');
  }

  return {
    proxyUrl: parsedProxy.toString(),
    targetUrl: `http://localhost:${String(port)}/webhooks/github`,
  };
}

function startTunnel(): void {
  const config = resolveTunnelConfig();
  console.log(`Forwarding ${config.proxyUrl} -> ${config.targetUrl}`);

  const child = spawn(
    'npx',
    ['--yes', 'smee-client', '--url', config.proxyUrl, '--target', config.targetUrl],
    { stdio: 'inherit' },
  );

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  startTunnel();
}
