import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { Ball } from '../src/models/Ball.js';
import { Match } from '../src/models/Match.js';
import { WinProbabilitySnapshot } from '../src/models/WinProbabilitySnapshot.js';
import {
  generateBallCommentary,
  shouldGenerateAICommentary,
} from '../src/services/aiCommentaryService.js';
import {
  createGeminiModerationProvider,
  moderateChatMessage,
  setModerationProvider,
} from '../src/services/chatModerationService.js';
import { ensureMatch, recordDelivery } from '../src/services/cricketEngine.js';
import {
  GeminiRateLimiter,
  GeminiRateLimitError,
  getGeminiRateLimiter,
  parseRetryAfterMs,
} from '../src/services/geminiRateLimiter.js';
import { askTheMatch } from '../src/services/matchQAService.js';
import {
  attachWinProbabilityHandlers,
  shouldExplainWinProbability,
} from '../src/services/winProbabilityRealtime.js';
import { clearWinProbabilityCache } from '../src/services/winProbabilityService.js';
import { ConnectionManager } from '../src/websocket/connectionManager.js';
import { attachWebSocketServer } from '../src/websocket/websocketServer.js';

const suffix = Date.now();
const matchId = `rl-test-${suffix}`;
let server;
let baseUrl;
let wsUrl;
let wsController;

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  await connectDB(env.mongodbUri);
  await ensureMatch({ matchId, title: 'Rate Limiter Test Match', oversLimit: 1 });

  // Seed 6 legal balls (1st innings complete -> 2nd innings chase ready, target 7)
  for (let i = 0; i < 6; i += 1) {
    await recordDelivery(matchId, {
      batter: 'Aarav Sharma',
      bowler: 'Kunal Shetty',
      batRuns: 1,
      extras: 0,
      extraType: null,
      isWicket: false,
      commentary: `Ball ${i + 1}`,
    });
  }

  const app = createApp();
  server = http.createServer(app);
  const cm = new ConnectionManager();
  wsController = attachWebSocketServer(server, { connectionManager: cm });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/ws`;
});

after(async () => {
  setModerationProvider(null);
  getGeminiRateLimiter().reset();
  clearWinProbabilityCache(matchId);
  if (wsController) await wsController.close();
  await Promise.all([
    WinProbabilitySnapshot.deleteMany({ matchId }),
    Ball.deleteMany({ matchId }),
    Match.deleteMany({ matchId }),
  ]);
  if (server?.listening) {
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnectDB();
});

describe('Gemini Rate Limiter, Deduplication & 429 Handling', () => {
  it('enforces conservative 8 RPM limit with 2-slot interactive headroom', async () => {
    let now = 100_000;
    const limiter = new GeminiRateLimiter({
      maxRequestsPerMinute: 8,
      reserveForInteractive: 2,
      nowFn: () => now,
      resultCacheTtlMs: 0,
    });

    // Background calls capped at 6 (8 - 2 reserve)
    for (let i = 0; i < 6; i += 1) {
      const res = await limiter.execute(async () => `bg-${i}`, { priority: 'background' });
      assert.equal(res, `bg-${i}`);
    }

    await assert.rejects(
      () => limiter.execute(async () => 'bg-overflow', { priority: 'background' }),
      (err) => err instanceof GeminiRateLimitError && err.reason === 'rpm_limit'
    );

    // Interactive user calls can still use the 2 reserved slots up to 8 total
    assert.equal(
      await limiter.execute(async () => 'user-1', { priority: 'interactive' }),
      'user-1'
    );
    assert.equal(
      await limiter.execute(async () => 'user-2', { priority: 'interactive' }),
      'user-2'
    );

    // 9th call (interactive) is rejected until sliding window advances
    await assert.rejects(
      () => limiter.execute(async () => 'user-overflow', { priority: 'interactive' }),
      (err) => err instanceof GeminiRateLimitError && err.reason === 'rpm_limit'
    );

    // Advance clock past 60s window -> budget resets cleanly
    now += 61_000;
    assert.equal(
      await limiter.execute(async () => 'after-window', { priority: 'background' }),
      'after-window'
    );
  });

  it('deduplicates simultaneous duplicate requests for the same match state', async () => {
    const limiter = new GeminiRateLimiter({ maxRequestsPerMinute: 8 });
    let upstreamCalls = 0;

    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        limiter.execute(
          async () => {
            upstreamCalls += 1;
            await new Promise((r) => setTimeout(r, 30));
            return 'Single shared AI response';
          },
          { dedupeKey: 'commentary:demo:1:42', priority: 'background' }
        )
      )
    );

    assert.equal(upstreamCalls, 1);
    assert.deepEqual(results, Array(5).fill('Single shared AI response'));
  });

  it('handles HTTP 429 with Retry-After, exponential backoff + jitter, and blocks calls during cooldown', async () => {
    let now = 200_000;
    const limiter = new GeminiRateLimiter({
      maxRequestsPerMinute: 8,
      baseBackoffMs: 10_000,
      maxBackoffMs: 60_000,
      jitterMs: 1_000,
      nowFn: () => now,
      rngFn: () => 0.5, // deterministic 500ms jitter
      resultCacheTtlMs: 0,
    });

    // Parses Retry-After headers and Gemini error text
    assert.equal(parseRetryAfterMs({ headers: { 'retry-after': '12' } }), 12_000);
    assert.equal(parseRetryAfterMs({ message: 'RESOURCE_EXHAUSTED: please retry in 18s' }), 18_000);

    let upstreamAttempts = 0;
    await assert.rejects(
      () =>
        limiter.execute(async () => {
          upstreamAttempts += 1;
          const err = new Error('429 RESOURCE_EXHAUSTED');
          err.status = 429;
          err.headers = { 'retry-after': '14' };
          throw err;
        }),
      (err) => err instanceof GeminiRateLimitError && err.retryAfterMs === 14_500
    );

    assert.equal(upstreamAttempts, 1);
    assert.equal(limiter.getStatus().inCooldown, true);

    // Subsequent call during cooldown must NOT hit upstream
    await assert.rejects(
      () =>
        limiter.execute(async () => {
          upstreamAttempts += 1;
          return 'should-not-run';
        }),
      (err) => err instanceof GeminiRateLimitError && err.reason === 'cooldown'
    );
    assert.equal(upstreamAttempts, 1);

    // Second 429 after cooldown expires triggers exponential backoff (10s * 2^1 = 20s + 500ms = 20.5s)
    now += 15_000;
    await assert.rejects(
      () =>
        limiter.execute(async () => {
          upstreamAttempts += 1;
          const err = new Error('Too many requests');
          err.statusCode = 429;
          throw err;
        }),
      (err) => err instanceof GeminiRateLimitError && err.retryAfterMs === 20_500
    );
    assert.equal(upstreamAttempts, 2);

    // After second cooldown, success resets 429 streak
    now += 21_000;
    const recovered = await limiter.execute(async () => 'recovered');
    assert.equal(recovered, 'recovered');
    assert.equal(limiter.getStatus().consecutive429s, 0);
    assert.equal(limiter.getStatus().inCooldown, false);
  });

  it('triggers AI commentary selectively for wickets, boundaries, end-of-over, and 50-run milestones', async () => {
    const routineDot = { matchId, seq: 1, over: 0, ball: 1, runs: 0, batRuns: 0, isWicket: false, isLegalDelivery: true };
    const routineSingle = { matchId, seq: 2, over: 0, ball: 2, runs: 1, batRuns: 1, isWicket: false, isLegalDelivery: true };
    const boundary4 = { matchId, seq: 3, over: 0, ball: 3, runs: 4, batRuns: 4, isWicket: false, isLegalDelivery: true };
    const boundary6 = { matchId, seq: 4, over: 0, ball: 4, runs: 6, batRuns: 6, isWicket: false, isLegalDelivery: true };
    const wicket = { matchId, seq: 5, over: 0, ball: 5, runs: 0, batRuns: 0, isWicket: true, dismissalType: 'bowled', isLegalDelivery: true };
    const overEnd = { matchId, seq: 6, over: 0, ball: 6, runs: 1, batRuns: 1, isWicket: false, isLegalDelivery: true };

    assert.equal(shouldGenerateAICommentary(routineDot, { runs: 10 }), false);
    assert.equal(shouldGenerateAICommentary(routineSingle, { runs: 11 }), false);
    assert.equal(shouldGenerateAICommentary(routineSingle, { runs: 50 }), true); // crosses 50 milestone
    assert.equal(shouldGenerateAICommentary(boundary4), true);
    assert.equal(shouldGenerateAICommentary(boundary6), true);
    assert.equal(shouldGenerateAICommentary(wicket), true);
    assert.equal(shouldGenerateAICommentary(overEnd), true);

    let aiCalls = 0;
    const mockAI = {
      isAvailable: () => true,
      generateText: async () => {
        aiCalls += 1;
        return 'AI boundary call!';
      },
    };
    const limiter = new GeminiRateLimiter({ maxRequestsPerMinute: 8 });

    const skipped = await generateBallCommentary({
      ball: routineDot,
      matchSnapshot: { battingTeam: 'India Blue', runs: 10, wickets: 0, overs: '0.1', runRate: 60 },
      aiClient: mockAI,
      rateLimiter: limiter,
    });
    assert.equal(skipped.source, 'fallback');
    assert.equal(skipped.skippedReason, 'routine_delivery');
    assert.equal(aiCalls, 0);

    const called = await generateBallCommentary({
      ball: boundary4,
      matchSnapshot: { battingTeam: 'India Blue', runs: 14, wickets: 0, overs: '0.3', runRate: 28 },
      aiClient: mockAI,
      rateLimiter: limiter,
    });
    assert.equal(called.source, 'gemini');
    assert.equal(aiCalls, 1);
  });

  it('skips redundant win-probability Gemini explanations while broadcasting numeric updates immediately', async () => {
    assert.equal(
      shouldExplainWinProbability({
        prediction: { available: true, cycle: 1, seq: 8, battingTeamProbability: 52.0 },
        previousPrediction: { available: true, cycle: 1, seq: 7, battingTeamProbability: 50.0 },
        lastBall: { isWicket: false, batRuns: 1 },
        lastExplained: { cycle: 1, seq: 7, timestamp: 100_000 },
        now: 105_000,
      }),
      false
    );

    assert.equal(
      shouldExplainWinProbability({
        prediction: { available: true, cycle: 1, seq: 8, battingTeamProbability: 58.0 },
        previousPrediction: { available: true, cycle: 1, seq: 7, battingTeamProbability: 50.0 },
        lastBall: { isWicket: false, batRuns: 2 },
        lastExplained: { cycle: 1, seq: 7, timestamp: 105_000 },
        now: 108_000,
      }),
      true // >= 5% swing
    );

    let aiCalls = 0;
    const limiter = new GeminiRateLimiter({ maxRequestsPerMinute: 8 });
    const unsub = attachWinProbabilityHandlers({
      connectionManager: wsController.connectionManager,
      rateLimiter: limiter,
      simulationCount: 500,
      aiClientProvider: () => ({
        isAvailable: () => true,
        generateText: async () => {
          aiCalls += 1;
          await new Promise((r) => setTimeout(r, 80));
          return 'Gemini explanation after opening chase ball.';
        },
      }),
    });

    try {
      const ws = new WebSocket(`${wsUrl}?matchId=${matchId}&since=6`);
      const events = [];
      ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
      await new Promise((resolve) => ws.once('open', resolve));
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Ball 7 (first chase ball -> triggers 1 Gemini explanation), Ball 8 (routine 1 run -> skips Gemini)
      await recordDelivery(matchId, {
        batter: 'Harsh Desai',
        bowler: 'Ishaan Sen',
        batRuns: 1,
        extras: 0,
        extraType: null,
        isWicket: false,
        commentary: 'Chase ball 1',
      });
      await recordDelivery(matchId, {
        batter: 'Yash Kapoor',
        bowler: 'Ishaan Sen',
        batRuns: 1,
        extras: 0,
        extraType: null,
        isWicket: false,
        commentary: 'Chase ball 2',
      });

      await new Promise((resolve, reject) => {
        const start = Date.now();
        const timer = setInterval(() => {
          const hasWp7 = events.some((e) => e.type === 'win_probability' && e.data?.seq === 7);
          const hasWp8 = events.some((e) => e.type === 'win_probability' && e.data?.seq === 8);
          if (hasWp7 && hasWp8) {
            clearInterval(timer);
            resolve();
          } else if (Date.now() - start > 5000) {
            clearInterval(timer);
            reject(new Error('Timed out waiting for win_probability updates'));
          }
        }, 20);
      });

      await new Promise((r) => setTimeout(r, 200));
      assert.ok(aiCalls <= 1, `Expected <= 1 Gemini explanation call for 2 routine balls, got ${aiCalls}`);
      ws.close();
    } finally {
      unsub();
    }
  });

  it('Ask the Match returns clear rate-limited fallback and chat moderation stays safe during 429 cooldown', async () => {
    const limiter = new GeminiRateLimiter({ maxRequestsPerMinute: 8, resultCacheTtlMs: 0 });
    // Put limiter into 429 cooldown
    limiter.record429({ status: 429, headers: { 'retry-after': '30' } });

    const qaRes = await askTheMatch({
      matchId,
      question: 'What is the current score?',
      aiClient: {
        isAvailable: () => true,
        generateText: async () => {
          throw new Error('Should not be called during 429 cooldown');
        },
      },
      rateLimiter: limiter,
    });
    assert.equal(qaRes.source, 'fallback');
    assert.equal(qaRes.rateLimited, true);
    assert.match(qaRes.answer, /rate-limited/i);

    setModerationProvider(
      createGeminiModerationProvider(
        {
          isAvailable: () => true,
          generateText: async () => {
            throw new Error('Should not be called during 429 cooldown');
          },
        },
        { rateLimiter: limiter }
      )
    );

    const abusive = await moderateChatMessage('You are a fucking idiot');
    assert.equal(abusive.allowed, false);

    const safe = await moderateChatMessage('Brilliant fielding effort!');
    assert.equal(safe.allowed, true);
    assert.equal(safe.provider, 'fallback');
  });
});
