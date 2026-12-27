import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { DEFAULT_GEMINI_MODEL, env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { GeminiAIClient, setAIClient } from '../src/services/aiClient.js';
import { getGeminiRateLimiter } from '../src/services/geminiRateLimiter.js';
import { generateBallCommentary } from '../src/services/aiCommentaryService.js';
import {
  createGeminiModerationProvider,
  moderateChatMessage,
  setModerationProvider,
} from '../src/services/chatModerationService.js';
import { ensureMatch, recordDelivery } from '../src/services/cricketEngine.js';

const suffix = Date.now();
const matchId = `p7-ai-${suffix}`;
let server;
let baseUrl;
let savedBall;

const request = async (path, { method = 'GET', body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data, headers: response.headers };
};

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  await connectDB(env.mongodbUri);
  await ensureMatch({ matchId, title: 'AI Grounding Test Match', oversLimit: 20 });

  // Seed a full over of 6 legal balls: 4 + 1 + 6 + 0 + W + 2 = 13 runs, 1 wicket
  const deliveries = [
    { batter: 'Aarav Sharma', bowler: 'Kunal Shetty', batRuns: 4, extraType: null, extras: 0, isWicket: false, commentary: 'Four through covers' },
    { batter: 'Aarav Sharma', bowler: 'Kunal Shetty', batRuns: 1, extraType: null, extras: 0, isWicket: false, commentary: 'Single to leg side' },
    { batter: 'Rohan Verma', bowler: 'Kunal Shetty', batRuns: 6, extraType: null, extras: 0, isWicket: false, commentary: 'Six over long-on!' },
    { batter: 'Rohan Verma', bowler: 'Kunal Shetty', batRuns: 0, extraType: null, extras: 0, isWicket: false, commentary: 'Dot ball' },
    { batter: 'Rohan Verma', bowler: 'Kunal Shetty', batRuns: 0, extraType: null, extras: 0, isWicket: true, dismissalType: 'caught', commentary: 'Caught at mid-off!' },
    { batter: 'Vikram Nair', bowler: 'Kunal Shetty', batRuns: 2, extraType: null, extras: 0, isWicket: false, commentary: 'Two runs' },
  ];

  for (const d of deliveries) {
    const out = await recordDelivery(matchId, d);
    savedBall = out.ball;
  }

  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(() => {
  getGeminiRateLimiter().reset();
});

after(async () => {
  getGeminiRateLimiter().reset();
  setModerationProvider(null);
  await Promise.all([
    Ball.deleteMany({ matchId }),
    Match.deleteMany({ matchId }),
  ]);
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Phase 7: AI Integration & Grounding', () => {
  it('POST /api/matches/:id/ask answers accurately from verified MongoDB stats (fallback mode)', async () => {
    setAIClient({ isAvailable: () => false });

    const scoreRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'What is the current score?' },
    });
    assert.equal(scoreRes.status, 200);
    assert.match(scoreRes.data.answer, /13\/1/);
    assert.match(scoreRes.data.answer, /1\.0/);

    const wicketsRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'How many wickets have fallen?' },
    });
    assert.equal(wicketsRes.status, 200);
    assert.match(wicketsRes.data.answer, /1 wicket/);

    const topBatRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'Who scored the most runs?' },
    });
    assert.equal(topBatRes.status, 200);
    assert.match(topBatRes.data.answer, /Rohan Verma/);
    assert.match(topBatRes.data.answer, /6/);

    const topBowlRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'Which bowler has taken the most wickets?' },
    });
    assert.equal(topBowlRes.status, 200);
    assert.match(topBowlRes.data.answer, /Kunal Shetty/);

    const lastOverRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'How many runs were scored in the last over?' },
    });
    assert.equal(lastOverRes.status, 200);
    assert.match(lastOverRes.data.answer, /13 run/);

    const refuseRes = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: 'Who won the 1992 Cricket World Cup?' },
    });
    assert.equal(refuseRes.status, 200);
    assert.match(refuseRes.data.answer, /unavailable/i);
  });

  it('POST /api/matches/:id/ask validates input and returns 404 for unknown match', async () => {
    const emptyQ = await request(`/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: { question: '   ' },
    });
    assert.equal(emptyQ.status, 400);

    const missing = await request('/api/matches/unknown-match-xyz/ask', {
      method: 'POST',
      body: { question: 'What is the score?' },
    });
    assert.equal(missing.status, 404);
  });

  it('generateBallCommentary updates DB with Gemini output and falls back gracefully on failure', async () => {
    const workingAI = {
      isAvailable: () => true,
      generateText: async () => 'Crisp two into the deep cover gap by Vikram Nair!',
    };
    const ok = await generateBallCommentary({
      ball: savedBall,
      matchSnapshot: { battingTeam: 'India Blue', runs: 13, wickets: 1, overs: '1.0', runRate: 13 },
      aiClient: workingAI,
    });
    assert.equal(ok.source, 'gemini');

    const stored = await Ball.findOne({ matchId, seq: savedBall.seq }).lean();
    assert.equal(stored.commentary, 'Crisp two into the deep cover gap by Vikram Nair!');

    const failingAI = {
      isAvailable: () => true,
      generateText: async () => {
        throw new Error('Quota exceeded');
      },
    };
    const fallback = await generateBallCommentary({
      ball: savedBall,
      matchSnapshot: { battingTeam: 'India Blue', runs: 13, wickets: 1, overs: '1.0', runRate: 13 },
      aiClient: failingAI,
    });
    assert.equal(fallback.source, 'fallback');
    assert.ok(fallback.commentary.length > 0);
  });

  it('Gemini moderation provider rejects flagged text and falls back on AI error', async () => {
    setModerationProvider(
      createGeminiModerationProvider({
        isAvailable: () => true,
        generateText: async () => '{"allowed": false, "reason": "Targeted harassment"}',
      })
    );
    const flagged = await moderateChatMessage('You should leave cricket forever, pathetic player');
    assert.equal(flagged.allowed, false);
    assert.equal(flagged.provider, 'gemini');

    setModerationProvider(
      createGeminiModerationProvider({
        isAvailable: () => true,
        generateText: async () => {
          throw new Error('Timeout');
        },
      })
    );
    const safeFallback = await moderateChatMessage('Great bowling effort!');
    assert.equal(safeFallback.allowed, true);
    assert.equal(safeFallback.provider, 'fallback');
  });

  it('GET /api/matches/:id/details and /summary return backend-calculated stats', async () => {
    const details = await request(`/api/matches/${matchId}/details`);
    assert.equal(details.status, 200);
    assert.equal(details.data.match.runs, 13);
    assert.equal(details.data.match.overSummaries.length, 1);

    const summary = await request(`/api/matches/${matchId}/summary`);
    assert.equal(summary.status, 200);
    assert.match(summary.data.summary, /13\/1/);
  });

  it('GeminiAIClient defaults to gemini-3.5-flash-lite and supports GEMINI_MODEL override', () => {
    assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
    const defaultClient = new GeminiAIClient({ apiKey: '', model: '' });
    assert.equal(defaultClient.getModel(), 'gemini-3.5-flash-lite');

    const customClient = new GeminiAIClient({ apiKey: '', model: 'gemini-custom-test' });
    assert.equal(customClient.getModel(), 'gemini-custom-test');
  });
});
