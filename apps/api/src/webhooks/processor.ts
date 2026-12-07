import type { AnalysisQueue } from '@failscope/queue';
import { ZodError } from 'zod';
import type { Logger } from '../logger.js';
import {
  handleInstallationEvent,
  handleInstallationRepositoriesEvent,
  handleWorkflowRunEvent,
} from './handlers.js';
import { verifyGitHubSignature } from './signature.js';
import type { WebhookStore } from './store.js';

export interface WebhookRequest {
  rawBody: Buffer;
  headers: {
    event?: string | undefined;
    deliveryId?: string | undefined;
    signature256?: string | undefined;
  };
}

export interface WebhookResponse {
  statusCode: number;
  body: Record<string, unknown>;
}

/**
 * Verifies, deduplicates, and dispatches incoming GitHub webhook requests.
 */
export async function processGitHubWebhook(
  request: WebhookRequest,
  deps: {
    webhookSecret: string;
    store: WebhookStore;
    queue: Pick<AnalysisQueue, 'enqueue'>;
    logger: Logger;
  },
): Promise<WebhookResponse> {
  const { rawBody, headers } = request;
  const { webhookSecret, store, logger } = deps;

  if (!verifyGitHubSignature(rawBody, headers.signature256, webhookSecret)) {
    logger.warn('Rejected webhook with invalid signature', {
      event: headers.event ?? 'unknown',
      deliveryId: headers.deliveryId ?? 'missing',
    });
    return { statusCode: 401, body: { error: 'Invalid webhook signature' } };
  }

  const eventType = headers.event?.trim();
  const deliveryId = headers.deliveryId?.trim();
  if (!eventType || !deliveryId) {
    return {
      statusCode: 400,
      body: { error: 'Missing X-GitHub-Event or X-GitHub-Delivery header' },
    };
  }

  let parsedPayload: unknown;
  try {
    parsedPayload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    return { statusCode: 400, body: { error: 'Invalid JSON payload' } };
  }

  try {
    const delivery = await store.processDelivery(deliveryId, eventType, async (store) => {
      let result;
      switch (eventType) {
        case 'installation':
          result = await handleInstallationEvent(parsedPayload, store, logger);
          break;
        case 'installation_repositories':
          result = await handleInstallationRepositoriesEvent(parsedPayload, store, logger);
          break;
        case 'workflow_run':
          result = await handleWorkflowRunEvent(parsedPayload, store, logger, deps.queue);
          break;
        default:
          logger.info('Ignoring unhandled webhook event type', { eventType, deliveryId });
          return { statusCode: 200, body: { status: 'ignored', eventType } };
      }

      return {
        statusCode: 200,
        body: {
          status: 'ok',
          eventType,
          ...result,
        },
      };
    });
    if (delivery.duplicate) {
      logger.info('Ignoring duplicate webhook delivery', { eventType, deliveryId });
      return { statusCode: 200, body: { status: 'duplicate', deliveryId } };
    }
    return delivery.result;
  } catch (error) {
    if (error instanceof ZodError) {
      logger.warn('Webhook payload validation failed', {
        eventType,
        deliveryId,
        issueCount: error.issues.length,
      });
      return { statusCode: 400, body: { error: 'Invalid webhook payload' } };
    }

    logger.error('Failed to process webhook event', {
      eventType,
      deliveryId,
    });
    return { statusCode: 500, body: { error: 'Internal server error' } };
  }
}
