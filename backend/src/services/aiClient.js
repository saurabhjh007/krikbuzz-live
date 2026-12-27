import { GoogleGenAI } from '@google/genai';
import { DEFAULT_GEMINI_MODEL, env } from '../config/env.js';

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
  constructor({ apiKey = env.geminiApiKey, model = env.geminiModel } = {}) {
    this.apiKey = (apiKey || '').trim();
    this.model = (model || DEFAULT_GEMINI_MODEL).trim();
    this.sdkClient = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  isAvailable() {
    return Boolean(this.sdkClient);
  }

  getModel() {
    return this.model;
  }

  async generateText({
    prompt,
    systemInstruction,
    temperature = 0.2,
    maxOutputTokens = 220,
    timeoutMs = 4500,
  }) {
    if (!this.sdkClient) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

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
  }
}

let activeClient = new GeminiAIClient();

export function getAIClient() {
  return activeClient;
}

export function setAIClient(client) {
  activeClient = client;
}
