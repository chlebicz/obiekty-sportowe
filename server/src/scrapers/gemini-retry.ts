import { ApiError } from '@google/genai';
import { Logger } from '@nestjs/common';

const logger = new Logger('GeminiRetry');

export interface GeminiRetryOptions {
  /**
   * Maximum number of retry attempts after the initial call fails. Defaults to 5.
   */
  maxRetries?: number;

  /**
   * Base delay in milliseconds before the first retry. Defaults to 1000.
   */
  initialDelayMs?: number;

  /**
   * Maximum delay in milliseconds between retries. Defaults to 30000.
   */
  maxDelayMs?: number;

  /**
   * Exponential backoff multiplier. Defaults to 2.
   */
  backoffFactor?: number;

  /**
   * Whether to apply random jitter to retry delays. Defaults to true.
   */
  jitter?: boolean;

  /**
   * Custom predicate to decide whether an error is retryable.
   */
  shouldRetry?: (error: unknown) => boolean;

  /**
   * Custom sleep function (useful for testing).
   */
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function isRetryableGeminiError(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }

  const parsed = JSON.parse(error.message) as {
    error?: { code?: number };
  };
  return parsed.error?.code === 503;
}

export async function withGeminiRetry<T>(
  fn: () => Promise<T>,
  options: GeminiRetryOptions = {},
): Promise<T> {
  const {
    maxRetries = 5,
    initialDelayMs = 1000,
    maxDelayMs = 30000,
    backoffFactor = 2,
    jitter = true,
    shouldRetry = isRetryableGeminiError,
    sleep = defaultSleep,
  } = options;

  let attempt = 0;

  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= maxRetries || !shouldRetry(error)) {
        throw error;
      }

      attempt += 1;
      const exponentialDelay = Math.min(
        initialDelayMs * Math.pow(backoffFactor, attempt - 1),
        maxDelayMs,
      );
      const delayMs = jitter
        ? Math.round(exponentialDelay * (0.5 + Math.random() * 0.5))
        : exponentialDelay;

      const reason = error instanceof Error ? error.message : String(error);
      logger.warn(
        `Gemini request failed (attempt ${attempt}/${maxRetries}). Retrying in ${delayMs}ms... Reason: ${reason}`,
      );

      await sleep(delayMs);
    }
  }
}
