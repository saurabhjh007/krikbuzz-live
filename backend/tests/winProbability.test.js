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
import { ensureMatch, recordDelivery, startNewMatchCycle } from '../src/services/cricketEngine.js';
import { generateWinProbabilityExplanation } from '../src/services/matchQAService.js';
import { attachWinProbabilityHandlers } from '../src/services/winProbabilityRealtime.js';
import {
  calculateAndStoreMatchWinProbability,
  clearWinProbabilityCache,
  computeWinProbability,
  createSeededRng,
  getCachedWinProbability,
  PROBABILITY_MODE,
} from '../src/services/winProbabilityService.js';
import { ConnectionManager } from '../src/websocket/connectionManager.js';
import { attachWebSocketServer } from '../src/websocket/websocketServer.js';

const suffix = Date.now();
const matchId = `wp-test-${suffix}`;

let server;
let baseUrl;
let wsUrl;
let wsController;
let unsubscribeWp;
let mockAiClient = { isAvailable: () => false };

const request = async (path) => {
  const response = await fetch(`${baseUrl}${path}`);
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
};

before(async () => {
  assert.ok(env.mongodbUri, 'MONGODB_URI must be configured in backend/.env');
  await connectDB(env.mongodbUri);

  // 1-over match so we can easily reach 2nd innings in integration tests
  await ensureMatch({ matchId, title: 'Win Probability Test Match', oversLimit: 1 });

  const app = createApp();
  server = http.createServer(app);
  const cm = new ConnectionManager();
  wsController = attachWebSocketServer(server, { connectionManager: cm });
  unsubscribeWp = attachWinProbabilityHandlers({
    connectionManager: cm,
    aiClientProvider: () => mockAiClient,
    simulationCount: 1000,
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}/ws`;
});

after(async () => {
  unsubscribeWp?.();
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

describe('Win Probability Predictor — Unit Edge Cases & Determinism', () => {
  const baseChase = {
    matchId: 'unit-chase',
    innings: 2,
    battingTeam: 'Mumbai Mavericks',
    bowlingTeam: 'India Blue',
    oversLimit: 20,
    target: 160,
    status: 'LIVE',
  };

  it('keeps probabilities within [0, 100] and summing strictly to 100', async () => {
    const res = await computeWinProbability(
      { ...baseChase, runs: 85, wickets: 3, legalBalls: 60 },
      { simulationCount: 2000, seed: 101 }
    );
    assert.equal(res.available, true);
    assert.ok(res.battingTeamProbability >= 0 && res.battingTeamProbability <= 100);
    assert.ok(res.bowlingTeamProbability >= 0 && res.bowlingTeamProbability <= 100);
    assert.equal(
      Math.round((res.battingTeamProbability + res.bowlingTeamProbability) * 10) / 10,
      100
    );
  });

  it('produces identical results for a seeded RNG', async () => {
    const state = { ...baseChase, runs: 110, wickets: 4, legalBalls: 84 };
    const r1 = await computeWinProbability(state, { simulationCount: 1500, seed: 999 });
    const r2 = await computeWinProbability(state, { simulationCount: 1500, seed: 999 });
    const r3 = await computeWinProbability(state, {
      simulationCount: 1500,
      rng: createSeededRng(999),
    });

    assert.equal(r1.battingTeamProbability, r2.battingTeamProbability);
    assert.equal(r1.battingTeamProbability, r3.battingTeamProbability);
    assert.equal(r1.bowlingTeamProbability, r2.bowlingTeamProbability);
  });

  it('returns 100 / 0 when chase has already reached target', async () => {
    const res = await computeWinProbability(
      { ...baseChase, runs: 160, wickets: 4, legalBalls: 100 },
      { simulationCount: 1000, seed: 1 }
    );
    assert.equal(res.available, true);
    assert.equal(res.status, 'DECIDED');
    assert.equal(res.battingTeamProbability, 100);
    assert.equal(res.bowlingTeamProbability, 0);
  });

  it('returns 0 / 100 for a mathematically impossible chase', async () => {
    const res = await computeWinProbability(
      { ...baseChase, runs: 100, wickets: 2, legalBalls: 119 }, // 60 needed off 1 ball
      { simulationCount: 2000, seed: 7 }
    );
    assert.equal(res.available, true);
    assert.equal(res.battingTeamProbability, 0);
    assert.equal(res.bowlingTeamProbability, 100);
  });

  it('handles all wickets lost (10) and no balls remaining cleanly', async () => {
    const allOut = await computeWinProbability(
      { ...baseChase, runs: 140, wickets: 10, legalBalls: 95 },
      { simulationCount: 1000 }
    );
    assert.equal(allOut.available, true);
    assert.equal(allOut.status, 'DECIDED');
    assert.equal(allOut.battingTeamProbability, 0);
    assert.equal(allOut.bowlingTeamProbability, 100);

    const noBallsLeft = await computeWinProbability(
      { ...baseChase, runs: 155, wickets: 5, legalBalls: 120 },
      { simulationCount: 1000 }
    );
    assert.equal(noBallsLeft.available, true);
    assert.equal(noBallsLeft.status, 'DECIDED');
    assert.equal(noBallsLeft.battingTeamProbability, 0);
    assert.equal(noBallsLeft.bowlingTeamProbability, 100);
  });

  it('handles ties, tie-adjusted win share, and mutually exclusive outcomes consistently', async () => {
    const tie = await computeWinProbability(
      { ...baseChase, runs: 159, wickets: 10, legalBalls: 105, status: 'COMPLETED' },
      { simulationCount: 1000 }
    );
    assert.equal(tie.available, true);
    assert.equal(tie.status, 'TIE');
    assert.equal(tie.probabilityMode, PROBABILITY_MODE);
    assert.equal(tie.battingTeamProbability, 50);
    assert.equal(tie.bowlingTeamProbability, 50);
    assert.equal(tie.tieProbability, 100);
    assert.deepEqual(tie.outcomes, { battingWin: 0, bowlingWin: 0, tie: 100 });

    // Live chase with 1 ball left and 2 runs needed to win (1 run ties) -> non-zero tie probability
    const liveTiePossible = await computeWinProbability(
      { ...baseChase, runs: 158, wickets: 4, legalBalls: 119 },
      { simulationCount: 5000, seed: 42 }
    );
    assert.ok(liveTiePossible.tieProbability > 0);
    assert.equal(
      Math.round((liveTiePossible.battingTeamProbability + liveTiePossible.bowlingTeamProbability) * 10) / 10,
      100
    );
    const outcomeSum =
      liveTiePossible.outcomes.battingWin +
      liveTiePossible.outcomes.bowlingWin +
      liveTiePossible.outcomes.tie;
    assert.equal(Math.round(outcomeSum * 10) / 10, 100);

    const wonCompleted = await computeWinProbability(
      { ...baseChase, runs: 162, wickets: 6, legalBalls: 118, status: 'COMPLETED' },
      { simulationCount: 1000 }
    );
    assert.equal(wonCompleted.battingTeamProbability, 100);
    assert.equal(wonCompleted.bowlingTeamProbability, 0);
    assert.deepEqual(wonCompleted.outcomes, { battingWin: 100, bowlingWin: 0, tie: 0 });
  });

  it('uses exact simulation upper bound for unreachable targets and prevents infinite loops', async () => {
    // 10 runs needed off 1 ball exceeds default upper bound (6 + 3*1 = 9) -> deterministic 0/100 shortcut
    const impossible = await computeWinProbability(
      { ...baseChase, runs: 150, wickets: 2, legalBalls: 119 },
      { simulationCount: 1000, seed: 11 }
    );
    assert.equal(impossible.battingTeamProbability, 0);
    assert.equal(impossible.bowlingTeamProbability, 100);
    assert.equal(impossible.simulationCount, 0);

    // 100% illegal-delivery custom table must still terminate cleanly due to streak & iteration cap
    const allWideOutcomes = [{ key: 'wide', runs: 1, isLegal: false, isWicket: false, prob: 1.0 }];
    const terminated = await computeWinProbability(
      { ...baseChase, runs: 150, wickets: 0, legalBalls: 118 },
      { simulationCount: 100, deliveryOutcomes: allWideOutcomes, seed: 1 }
    );
    assert.equal(terminated.available, true);
    assert.equal(
      Math.round((terminated.battingTeamProbability + terminated.bowlingTeamProbability) * 10) / 10,
      100
    );
  });

  it('returns explicit unavailable state during 1st innings with simulation projection', async () => {
    const firstInn = await computeWinProbability(
      {
        matchId: 'unit-1st',
        innings: 1,
        battingTeam: 'India Blue',
        bowlingTeam: 'Mumbai Mavericks',
        runs: 48,
        wickets: 1,
        legalBalls: 36,
        oversLimit: 20,
        target: null,
        status: 'LIVE',
      },
      { simulationCount: 1000, seed: 42 }
    );
    assert.equal(firstInn.available, false);
    assert.equal(firstInn.status, 'UNAVAILABLE_FIRST_INNINGS');
    assert.equal(firstInn.battingTeamProbability, null);
    assert.equal(firstInn.bowlingTeamProbability, null);
    assert.ok(firstInn.projectedScore > 48);
    assert.match(firstInn.unavailableReason, /target/i);
  });

  it('returns unavailable state for invalid match inputs without NaN', async () => {
    const invalid = await computeWinProbability({
      innings: 2,
      runs: -5,
      wickets: 12,
      legalBalls: 200,
      oversLimit: 20,
      target: null,
    });
    assert.equal(invalid.available, false);
    assert.equal(invalid.status, 'UNAVAILABLE_INVALID_STATE');
    assert.equal(invalid.battingTeamProbability, null);
  });
});

describe('Win Probability Predictor — REST, WebSocket & Gemini Integration', () => {
  it('GET /api/matches/:id/win-probability handles 1st innings unavailable, 400, and 404', async () => {
    const badId = await request('/api/matches/bad id!/win-probability');
    assert.equal(badId.status, 400);

    const missing = await request('/api/matches/unknown-match-xyz/win-probability');
    assert.equal(missing.status, 404);

    const res = await request(`/api/matches/${matchId}/win-probability`);
    assert.equal(res.status, 200);
    assert.equal(res.data.matchId, matchId);
    assert.equal(res.data.winProbability.available, false);
    assert.equal(res.data.winProbability.status, 'UNAVAILABLE_FIRST_INNINGS');
    assert.deepEqual(res.data.history, []);
  });

  it('broadcasts win_probability over WebSocket in 2nd innings and never delays ball events even when Gemini fails', async () => {
    // Complete 1st innings (1 over = 6 legal balls, scoring 12 runs -> target 13)
    for (let i = 0; i < 6; i += 1) {
      await recordDelivery(matchId, {
        batter: 'Aarav Sharma',
        bowler: 'Kunal Shetty',
        batRuns: 2,
        extras: 0,
        extraType: null,
        isWicket: false,
        commentary: `Innings 1 ball ${i + 1}`,
      });
    }

    // Configure failing/slow Gemini mock to verify zero impact on ball broadcast & fallback
    mockAiClient = {
      isAvailable: () => true,
      generateText: async () => {
        await new Promise((r) => setTimeout(r, 80));
        throw new Error('Simulated Gemini failure');
      },
    };

    const ws = new WebSocket(`${wsUrl}?matchId=${matchId}&since=6`);
    const events = [];
    ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
    await new Promise((resolve) => ws.once('open', resolve));
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Deliver ball 1 of 2nd innings (chase target = 13)
    const t0 = Date.now();
    await recordDelivery(matchId, {
      batter: 'Harsh Desai',
      bowler: 'Ishaan Sen',
      batRuns: 4,
      extras: 0,
      extraType: null,
      isWicket: false,
      commentary: 'Chase starts with a boundary!',
    });

    await new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        const hasBall = events.some((e) => e.type === 'ball' && e.seq === 7);
        const hasProb = events.some((e) => e.type === 'win_probability' && e.data?.seq === 7);
        if (hasBall && hasProb) {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - start > 5000) {
          clearInterval(timer);
          reject(new Error(`Missing WS events. Got: ${JSON.stringify(events)}`));
        }
      }, 20);
    });
    const elapsed = Date.now() - t0;
    assert.ok(elapsed < 3000, `Expected fast WS delivery, took ${elapsed}ms`);

    const wpEvent = events.find((e) => e.type === 'win_probability' && e.data?.seq === 7);
    assert.ok(wpEvent);
    assert.equal(wpEvent.data.available, true);
    assert.equal(wpEvent.data.innings, 2);
    assert.equal(wpEvent.data.target, 13);
    assert.equal(wpEvent.data.currentScore, '4/0');
    assert.equal(
      Math.round((wpEvent.data.battingTeamProbability + wpEvent.data.bowlingTeamProbability) * 10) / 10,
      100
    );

    // REST endpoint should now return available chase prediction + real chase history points (seq 6 at 0.0 ov + seq 7 at 0.1 ov)
    const restRes = await request(`/api/matches/${matchId}/win-probability`);
    assert.equal(restRes.status, 200);
    assert.equal(restRes.data.winProbability.available, true);
    assert.equal(restRes.data.winProbability.seq, 7);
    assert.deepEqual(
      restRes.data.history.map((h) => h.seq),
      [6, 7]
    );

    ws.close();
  });

  it('Gemini explanation uses verified probabilities without modifying numerical percentages', async () => {
    const prediction = await computeWinProbability(
      {
        matchId: 'ai-explain-test',
        innings: 2,
        battingTeam: 'Mumbai Mavericks',
        bowlingTeam: 'India Blue',
        runs: 100,
        wickets: 3,
        legalBalls: 78,
        oversLimit: 20,
        target: 160,
        status: 'LIVE',
      },
      { simulationCount: 1000, seed: 55 }
    );

    const originalBat = prediction.battingTeamProbability;
    const originalBowl = prediction.bowlingTeamProbability;

    const okResult = await generateWinProbabilityExplanation({
      prediction,
      aiClient: {
        isAvailable: () => true,
        generateText: async () =>
          `Mumbai Mavericks hold ${originalBat}% after reaching 100/3 with 7 wickets in hand.`,
      },
    });
    assert.equal(okResult.source, 'gemini');
    assert.equal(prediction.battingTeamProbability, originalBat);
    assert.equal(prediction.bowlingTeamProbability, originalBowl);

    const fallbackResult = await generateWinProbabilityExplanation({
      prediction,
      aiClient: {
        isAvailable: () => true,
        generateText: async () => {
          throw new Error('API quota exceeded');
        },
      },
    });
    assert.equal(fallbackResult.source, 'fallback');
    assert.ok(fallbackResult.explanation.includes(String(originalBat)));
  });

  it('prevents stale cache overwrites, recovers snapshot after cache clear, and isolates match cycles', async () => {
    const latestMatch = await Match.findOne({ matchId }).lean();
    assert.ok(latestMatch);

    // Ensure latest snapshot (seq 7) is cached
    await calculateAndStoreMatchWinProbability(latestMatch, { simulationCount: 200 });
    assert.equal(getCachedWinProbability(matchId)?.seq, 7);

    // Attempt to calculate an older seq (seq 6) -> must NOT overwrite seq 7 in cache
    await calculateAndStoreMatchWinProbability(
      { ...latestMatch, lastSeq: 6, runs: 0, legalBalls: 0 },
      { simulationCount: 200 }
    );
    assert.equal(getCachedWinProbability(matchId)?.seq, 7);

    // Simulate backend restart by clearing in-memory cache -> REST must recover seq 7 from MongoDB
    clearWinProbabilityCache(matchId);
    assert.equal(getCachedWinProbability(matchId), null);

    const recovered = await request(`/api/matches/${matchId}/win-probability`);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.data.winProbability.seq, 7);
    assert.equal(recovered.data.winProbability.probabilityMode, PROBABILITY_MODE);
    assert.ok(recovered.data.winProbability.outcomes);
    assert.deepEqual(
      recovered.data.history.map((h) => h.seq),
      [6, 7]
    );

    // Starting a new match cycle must isolate probability history for cycle 2
    await startNewMatchCycle(matchId);
    clearWinProbabilityCache(matchId);
    const cycle2Res = await request(`/api/matches/${matchId}/win-probability`);
    assert.equal(cycle2Res.status, 200);
    assert.equal(cycle2Res.data.winProbability.cycle, 2);
    assert.equal(cycle2Res.data.winProbability.available, false);
    assert.deepEqual(cycle2Res.data.history, []);
  });
});
