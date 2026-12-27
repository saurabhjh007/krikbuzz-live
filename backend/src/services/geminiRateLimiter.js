import { env } from '../config/env.js';

const ONE_MINUTE_MS = 60_000;
const DEFAULT_BASE_BACKOFF_MS = 15_000;
const DEFAULT_MAX_BACKOFF_MS = 120_000;
const DEFAULT_JITTER_MS = 3_000;
const RESULT_CACHE_TTL_MS = 30_000;
const MAX_CACHED_RESULTS = 200;

export class GeminiRateLimitError extends Error {
  constructor(message, { retryAfterMs = 0, reason = 'rate_limit' } = {}) {
    super(message);
    this.name = 'GeminiRateLimitError';
    this.statusCode = 429;
    this.retryAfterMs = retryAfterMs;
    this.reason = reason;
  }
}

export function isRateLimitError(error) {
  if (!error) return false;
  if (error instanceof GeminiRateLimitError) return true;
  if (error.status === 429 || error.statusCode === 429 || error.code === 429) return true;
  if (error.response?.status === 429) return true;
  const msg = String(error.message || '');
  return /\b429\b|RESOURCE_EXHAUSTED|rate[- ]?limit|quota exceeded|too many requests/i.test(msg);
}

/**
 * Extracts retry-after delay in milliseconds from HTTP headers, error properties,
 * or standard Gemini API error messages without logging sensitive payloads.
 */
export function parseRetryAfterMs(error, now = Date.now()) {
  if (!error) return 0;

  if (Number.isFinite(error.retryAfterMs) && error.retryAfterMs > 0) {
    return Math.trunc(error.retryAfterMs);
  }

  const rawHeader =
    error.headers?.['retry-after'] ??
    error.headers?.get?.('retry-after') ??
    error.response?.headers?.['retry-after'] ??
    error.response?.headers?.get?.('retry-after');

  if (rawHeader !== undefined && rawHeader !== null) {
    const asSeconds = Number(rawHeader);
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      return Math.ceil(asSeconds * 1000);
    }
    const asDate = Date.parse(String(rawHeader));
    if (Number.isFinite(asDate) && asDate > now) {
      return asDate - now;
    }
  }

  const msg = String(error.message || '');
  const secondsMatch = msg.match(/retry(?:ing)?(?:\s+in|\s+after)?\s+(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?/i);
  if (secondsMatch) {
    return Math.ceil(Number(secondsMatch[1]) * 1000);
  }

  const retryDelayMatch = msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i);
  if (retryDelayMatch) {
    return Math.ceil(Number(retryDelayMatch[1]) * 1000);
  }

  return 0;
}

/**
 * Centralized Gemini API request rate limiter shared across all AI services.
 * Enforces:
 * - Conservative RPM cap (default 8 requests/minute per backend instance)
 * - Priority reserve so background tasks leave headroom for interactive user requests
 * - In-flight request deduplication & short-TTL state caching by `dedupeKey`
 * - HTTP 429 cooldown with Retry-After support and exponential backoff + jitter
 */
export class GeminiRateLimiter {
  constructor({
    maxRequestsPerMinute = env.geminiMaxRpm || 8,
    windowMs = ONE_MINUTE_MS,
    reserveForInteractive = 2,
    baseBackoffMs = DEFAULT_BASE_BACKOFF_MS,
    maxBackoffMs = DEFAULT_MAX_BACKOFF_MS,
    jitterMs = DEFAULT_JITTER_MS,
    resultCacheTtlMs = RESULT_CACHE_TTL_MS,
    nowFn = () => Date.now(),
    rngFn = Math.random,
  } = {}) {
    this.maxRequestsPerMinute = Math.max(1, Math.trunc(maxRequestsPerMinute));
    this.windowMs = Math.max(1000, Math.trunc(windowMs));
    // Only reserve interactive slots when RPM limit is >= 4
    this.reserveForInteractive =
      this.maxRequestsPerMinute >= 4
        ? Math.min(reserveForInteractive, this.maxRequestsPerMinute - 1)
        : 0;
    this.baseBackoffMs = baseBackoffMs;
    this.maxBackoffMs = maxBackoffMs;
    this.jitterMs = jitterMs;
    this.resultCacheTtlMs = resultCacheTtlMs;
    this.nowFn = nowFn;
    this.rngFn = rngFn;

    this.requestTimestamps = [];
    this.cooldownUntil = 0;
    this.consecutive429s = 0;
    this.inFlight = new Map();
    this.resultCache = new Map();
  }

  pruneTimestamps(now = this.nowFn()) {
    const cutoff = now - this.windowMs;
    while (this.requestTimestamps.length > 0 && this.requestTimestamps[0] <= cutoff) {
      this.requestTimestamps.shift();
    }
  }

  getStatus() {
    const now = this.nowFn();
    this.pruneTimestamps(now);
    const cooldownRemainingMs = Math.max(0, this.cooldownUntil - now);
    return {
      maxRequestsPerMinute: this.maxRequestsPerMinute,
      usedInWindow: this.requestTimestamps.length,
      remainingInWindow: Math.max(0, this.maxRequestsPerMinute - this.requestTimestamps.length),
      inCooldown: cooldownRemainingMs > 0,
      cooldownRemainingMs,
      consecutive429s: this.consecutive429s,
      inFlightCount: this.inFlight.size,
    };
  }

  getCachedResult(dedupeKey) {
    if (!dedupeKey) return undefined;
    const entry = this.resultCache.get(dedupeKey);
    if (!entry) return undefined;
    if (this.nowFn() > entry.expiresAt) {
      this.resultCache.delete(dedupeKey);
      return undefined;
    }
    return entry.value;
  }

  setCachedResult(dedupeKey, value) {
    if (!dedupeKey || this.resultCacheTtlMs <= 0) return;
    if (this.resultCache.size >= MAX_CACHED_RESULTS) {
      const oldestKey = this.resultCache.keys().next().value;
      this.resultCache.delete(oldestKey);
    }
    this.resultCache.set(dedupeKey, {
      value,
      expiresAt: this.nowFn() + this.resultCacheTtlMs,
    });
  }

  record429(error) {
    const now = this.nowFn();
    this.consecutive429s += 1;

    const retryAfterMs = parseRetryAfterMs(error, now);
    const expDelay = Math.min(
      this.maxBackoffMs,
      this.baseBackoffMs * 2 ** (this.consecutive429s - 1)
    );
    const jitter = Math.round(this.rngFn() * this.jitterMs);
    const backoffMs = Math.min(
      this.maxBackoffMs,
      Math.max(retryAfterMs, expDelay) + jitter
    );

    this.cooldownUntil = Math.max(this.cooldownUntil, now + backoffMs);
    console.warn(
      `[gemini-limiter] HTTP 429 detected (streak=${this.consecutive429s}). Pausing Gemini calls for ${backoffMs}ms.`
    );
    return backoffMs;
  }

  reset429State() {
    this.consecutive429s = 0;
    this.cooldownUntil = 0;
  }

  /**
   * Checks quota/cooldown without consuming a slot.
   */
  canExecute(priority = 'background') {
    const now = this.nowFn();
    if (now < this.cooldownUntil) {
      return {
        allowed: false,
        reason: 'cooldown',
        retryAfterMs: this.cooldownUntil - now,
      };
    }

    this.pruneTimestamps(now);
    const limitForPriority =
      priority === 'interactive'
        ? this.maxRequestsPerMinute
        : Math.max(1, this.maxRequestsPerMinute - this.reserveForInteractive);

    if (this.requestTimestamps.length >= limitForPriority) {
      const oldest = this.requestTimestamps[0];
      const retryAfterMs = Math.max(1000, oldest + this.windowMs - now);
      return {
        allowed: false,
        reason: 'rpm_limit',
        retryAfterMs,
      };
    }

    return { allowed: true, reason: null, retryAfterMs: 0 };
  }

  /**
   * Executes a Gemini API call protected by deduplication, RPM cap, and 429 backoff.
   */
  async execute(fn, { dedupeKey = null, priority = 'background', useCache = true } = {}) {
    if (dedupeKey && useCache) {
      const cached = this.getCachedResult(dedupeKey);
      if (cached !== undefined) {
        return cached;
      }
    }

    if (dedupeKey && this.inFlight.has(dedupeKey)) {
      return this.inFlight.get(dedupeKey);
    }

    const check = this.canExecute(priority);
    if (!check.allowed) {
      throw new GeminiRateLimitError(
        check.reason === 'cooldown'
          ? 'Gemini API is in 429 cooldown.'
          : 'Gemini API request budget reached for the current minute.',
        { retryAfterMs: check.retryAfterMs, reason: check.reason }
      );
    }

    this.requestTimestamps.push(this.nowFn());

    const promise = (async () => {
      try {
        const result = await fn();
        this.reset429State();
        if (dedupeKey && useCache) {
          this.setCachedResult(dedupeKey, result);
        }
        return result;
      } catch (error) {
        if (isRateLimitError(error)) {
          const retryMs = this.record429(error);
          throw new GeminiRateLimitError('Gemini API returned HTTP 429.', {
            retryAfterMs: retryMs,
            reason: 'upstream_429',
          });
        }
        throw error;
      } finally {
        if (dedupeKey) {
          this.inFlight.delete(dedupeKey);
        }
      }
    })();

    if (dedupeKey) {
      this.inFlight.set(dedupeKey, promise);
    }

    return promise;
  }

  reset() {
    this.requestTimestamps = [];
    this.cooldownUntil = 0;
    this.consecutive429s = 0;
    this.inFlight.clear();
    this.resultCache.clear();
  }
}

let sharedLimiter = new GeminiRateLimiter();

export function getGeminiRateLimiter() {
  return sharedLimiter;
}

export function setGeminiRateLimiter(limiter) {
  sharedLimiter = limiter;
}

/**
 * Invokes `aiClient.generateText(...)` through a rate limiter exactly once,
 * whether `aiClient` is `GeminiAIClient` (built-in limiter) or a plain mock object.
 */
export async function invokeWithLimiter(
  aiClient,
  generateArgs,
  { dedupeKey = null, priority = 'background', useCache = true, rateLimiter = null } = {}
) {
  if (aiClient?.handlesRateLimit) {
    return aiClient.generateText({
      ...generateArgs,
      dedupeKey,
      priority,
      useCache,
    });
  }

  const limiter = rateLimiter || sharedLimiter;
  return limiter.execute(() => aiClient.generateText(generateArgs), {
    dedupeKey,
    priority,
    useCache,
  });
}
