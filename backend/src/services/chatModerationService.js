import crypto from 'node:crypto';
import { invokeWithLimiter } from './geminiRateLimiter.js';

/**
 * Pluggable chat moderation service.
 * Phase 6 uses a deterministic fallback policy.
 * Phase 7 plugs Gemini AI moderation in via setModerationProvider() while keeping
 * this fallback active whenever AI is unavailable, rate-limited, or times out.
 */

const BLOCKED_PATTERNS = [
  /\b(kill\s+yourself|kys|i\s+will\s+kill\s+you|murder\s+you|die\s+you|shoot\s+you|hang\s+yourself)\b/i,
  /\b(terrorist|rape|rapist|lynch|pedophile)\b/i,
  /\b(fuck\s+you|fucking\s+idiot|motherfucker|asshole|bitch|bastard|slut|whore|cunt|dickhead|retard|faggot|nigger|chutiya|madarchod|behenchod|bhosdike|harami|randi)\b/i,
  /\b(go\s+back\s+to\s+your\s+country|hate\s+all\s+\w+)\b/i,
  /\b(you\s+are\s+a\s+(loser|moron|scum|vermin|trash|idiots?))\b/i,
];

let externalModerationProvider = null;

/**
 * Registers an optional AI moderation provider (e.g. Gemini in Phase 7).
 * Provider must accept `text` and return `{ allowed: boolean, reason?: string }`.
 */
export function setModerationProvider(provider) {
  externalModerationProvider = provider;
}

export function fallbackModerateText(text) {
  const normalized = String(text || '').trim();
  if (!normalized) {
    return {
      allowed: false,
      reason: 'Message cannot be empty.',
      provider: 'fallback',
    };
  }

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(normalized)) {
      return {
        allowed: false,
        reason: 'Message blocked due to abusive or harmful language.',
        provider: 'fallback',
      };
    }
  }

  return {
    allowed: true,
    reason: null,
    provider: 'fallback',
  };
}

/**
 * Moderates a fan chat message. Uses the configured AI provider when available,
 * gracefully falling back to deterministic safety rules on error/timeout.
 */
export async function moderateChatMessage(text) {
  // Always run deterministic baseline screen first for instant protection against severe abuse
  const baseline = fallbackModerateText(text);
  if (!baseline.allowed) {
    return baseline;
  }

  if (typeof externalModerationProvider === 'function') {
    try {
      const result = await externalModerationProvider(text);
      if (result && typeof result.allowed === 'boolean') {
        return {
          allowed: result.allowed,
          reason: result.allowed ? null : result.reason || 'Message flagged by AI moderation.',
          provider: 'gemini',
        };
      }
    } catch (error) {
      console.warn('[moderation] AI provider failed, using fallback policy:', error.message);
    }
  }

  return baseline;
}

/**
 * Builds a Gemini-backed moderation provider that classifies harassment, hate speech,
 * threats, and targeted abuse. Falls back safely to deterministic moderation on failure.
 */
export function createGeminiModerationProvider(aiClient, { rateLimiter = null } = {}) {
  return async (text) => {
    if (!aiClient?.isAvailable()) {
      return null;
    }

    const normalized = String(text || '').trim().toLowerCase();
    const digest = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
    const dedupeKey = `moderation:${digest}`;

    const raw = await invokeWithLimiter(
      aiClient,
      {
        systemInstruction:
          'You are a strict live-sports chat moderator. Detect harassment, hate speech, threats, targeted abuse, slurs, or serious abusive content. Normal cricket banter (e.g. "what a smash", "unlucky bowler", "go team") is allowed. Respond ONLY with valid JSON: {"allowed": true} or {"allowed": false, "reason": "short reason"}.',
        prompt: `Message to moderate: ${JSON.stringify(text)}`,
        temperature: 0,
        maxOutputTokens: 60,
        timeoutMs: 3000,
      },
      { dedupeKey, priority: 'interactive', rateLimiter }
    );

    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned);
    if (typeof parsed.allowed !== 'boolean') {
      throw new Error('Malformed moderation JSON from Gemini');
    }
    return {
      allowed: parsed.allowed,
      reason: parsed.reason || null,
    };
  };
}
