import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, env } from '../config/env.js';
import { getGeminiRateLimiter } from './geminiRateLimiter.js';

const withTimeout = (promise, timeoutMs) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`AI request timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();

    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

/**
 * Model-agnostic AI client abstraction wrapping the official @google/genai SDK.
 * API key remains strictly server-side; model can be changed via GEMINI_MODEL.
 */
export class GeminiAIClient {
  constructor({
    apiKey = env.geminiApiKey,
    model = env.geminiModel,
    rateLimiter = null,
  } = {}) {
    this.apiKey = (apiKey || '').trim();
    this.model = (model || DEFAULT_GEMINI_MODEL).trim();
    this.rateLimiter = rateLimiter;
    this.handlesRateLimit = true;
    this.sdkClient = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  isAvailable() {
    return Boolean(this.sdkClient);
  }

  getModel() {
    return this.model;
  }

  getRateLimiter() {
    return this.rateLimiter || getGeminiRateLimiter();
  }

  async generateText({
    prompt,
    systemInstruction,
    temperature = 0.2,
    maxOutputTokens = 220,
    timeoutMs = 4500,
    dedupeKey = null,
    priority = 'background',
    useCache = true,
  }) {
    if (!this.sdkClient) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const limiter = this.getRateLimiter();

    return limiter.execute(
      async () => {
        const requestPromise = this.sdkClient.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction,
            temperature,
            maxOutputTokens,
          },
        });

        const response = await withTimeout(requestPromise, timeoutMs);
        const text = typeof response?.text === 'string' ? response.text.trim() : '';
        if (!text) {
          throw new Error('Gemini returned an empty response');
        }
        return text;
      },
      { dedupeKey, priority, useCache }
    );
  }
}

let activeClient = new GeminiAIClient();

export function getAIClient() {
  return activeClient;
}

export function setAIClient(client) {
  activeClient = client;
}
