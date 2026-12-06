import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { API_SERVICE_NAME } from './index.js';
import type { Logger } from './logger.js';
import { processGitHubWebhook } from './webhooks/processor.js';
import type { WebhookStore } from './webhooks/store.js';

const MAX_BODY_BYTES = 5 * 1024 * 1024;

export interface ApiServerDeps {
  webhookSecret: string;
  store: WebhookStore;
  logger: Logger;
}

class PayloadTooLargeError extends Error {
  public constructor() {
    super('Request body exceeds maximum allowed size.');
  }
}

function readHeader(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function readRawBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    req.on('data', (chunk: Buffer | string) => {
      if (settled) {
        return;
      }
      const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });

    req.on('error', (error) => {
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
  });
}

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

/**
 * Creates the HTTP server for FailScope API routes.
 */
export function createApiServer(deps: ApiServerDeps): Server {
  return createServer((req, res) => {
    void (async () => {
      const method = req.method ?? 'GET';
      const url = (req.url ?? '/').split('?')[0] ?? '/';

      if (method === 'GET' && url === '/health') {
        sendJson(res, 200, { status: 'ok', service: API_SERVICE_NAME });
        return;
      }

      if (method === 'POST' && url === '/webhooks/github') {
        try {
          const rawBody = await readRawBody(req);
          const result = await processGitHubWebhook(
            {
              rawBody,
              headers: {
                event: readHeader(req, 'x-github-event'),
                deliveryId: readHeader(req, 'x-github-delivery'),
                signature256: readHeader(req, 'x-hub-signature-256'),
              },
            },
            deps,
          );
          sendJson(res, result.statusCode, result.body);
        } catch (error) {
          if (error instanceof PayloadTooLargeError) {
            sendJson(res, 413, { error: error.message });
            return;
          }
          deps.logger.error('Unhandled webhook request error', {
            errorMessage: error instanceof Error ? error.message : 'Unknown error',
          });
          sendJson(res, 500, { error: 'Internal server error' });
        }
        return;
      }

      sendJson(res, 404, { error: 'Not Found' });
    })();
  });
}
