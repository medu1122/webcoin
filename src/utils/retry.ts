import { config } from '../config';
import logger from './logger';

export interface RetryOptions {
  maxRetries?: number;
  backoffMs?: number;
  operation: string;
}

/**
 * Retry function with exponential backoff
 */
export async function retryOperation<T>(
  fn: () => Promise<T>,
  options: RetryOptions
): Promise<T> {
  const maxRetries = options.maxRetries || config.retryMax;
  const backoffMs = options.backoffMs || config.retryBackoffMs;
  
  let lastError: Error;
  
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error as Error;
      
      if (attempt === maxRetries) {
        logger.error(`${options.operation} failed after ${maxRetries} attempts`, {
          error: lastError.message,
          stack: lastError.stack
        });
        throw lastError;
      }
      
      const delay = backoffMs * Math.pow(2, attempt - 1);
      logger.warn(`${options.operation} failed, retrying in ${delay}ms (attempt ${attempt}/${maxRetries})`, {
        error: lastError.message
      });
      
      await sleep(delay);
    }
  }
  
  throw lastError!;
}

/**
 * Sleep for given milliseconds
 */
export function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Rate limiting helper
 */
export class RateLimiter {
  private requests: number[] = [];
  
  constructor(
    private maxRequests: number,
    private windowMs: number
  ) {}
  
  async waitIfNeeded(): Promise<void> {
    const now = Date.now();
    
    // Remove requests outside the window
    this.requests = this.requests.filter(time => now - time < this.windowMs);
    
    if (this.requests.length >= this.maxRequests) {
      const oldestRequest = Math.min(...this.requests);
      const waitTime = this.windowMs - (now - oldestRequest);
      
      if (waitTime > 0) {
        logger.debug(`Rate limit reached, waiting ${waitTime}ms`);
        await sleep(waitTime);
      }
    }
    
    this.requests.push(now);
  }
}