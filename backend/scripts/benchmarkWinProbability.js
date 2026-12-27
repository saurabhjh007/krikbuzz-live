import { performance } from 'node:perf_hooks';
import { computeWinProbability } from '../src/services/winProbabilityService.js';

const SIM_COUNT = 10_000;

const chaseMidInnings = {
  matchId: 'bench-mid',
  innings: 2,
  battingTeam: 'Mumbai Mavericks',
  bowlingTeam: 'India Blue',
  runs: 64,
  wickets: 2,
  legalBalls: 48, // 12 overs remaining (72 legal balls)
  oversLimit: 20,
  target: 170,
  status: 'LIVE',
};

const chaseStart = {
  matchId: 'bench-start',
  innings: 2,
  battingTeam: 'Mumbai Mavericks',
  bowlingTeam: 'India Blue',
  runs: 0,
  wickets: 0,
  legalBalls: 0, // Full 20 overs remaining (120 legal balls)
  oversLimit: 20,
  target: 170,
  status: 'LIVE',
};

const measureEventLoopLag = async (fn) => {
  let maxLagMs = 0;
  let last = performance.now();
  const sampler = setInterval(() => {
    const now = performance.now();
    const lag = Math.max(0, now - last - 5);
    if (lag > maxLagMs) maxLagMs = lag;
    last = now;
  }, 5);

  const start = performance.now();
  const result = await fn();
  const elapsedMs = performance.now() - start;
  clearInterval(sampler);
  return { elapsedMs: Math.round(elapsedMs * 100) / 100, maxLagMs: Math.round(maxLagMs * 100) / 100, result };
};

// Warm up V8 JIT
await computeWinProbability(chaseMidInnings, { simulationCount: 1000, seed: 1 });

const midSync = await measureEventLoopLag(() =>
  computeWinProbability(chaseMidInnings, { simulationCount: SIM_COUNT, yieldEveryChunk: false })
);

const midChunked = await measureEventLoopLag(() =>
  computeWinProbability(chaseMidInnings, { simulationCount: SIM_COUNT, yieldEveryChunk: true })
);

const startChunked = await measureEventLoopLag(() =>
  computeWinProbability(chaseStart, { simulationCount: SIM_COUNT, yieldEveryChunk: true })
);

console.log(
  JSON.stringify(
    {
      simulationCount: SIM_COUNT,
      midInningsSync: {
        elapsedMs: midSync.elapsedMs,
        maxEventLoopLagMs: midSync.maxLagMs,
        prob: `${midSync.result.battingTeamProbability}% / ${midSync.result.bowlingTeamProbability}%`,
      },
      midInningsChunked: {
        elapsedMs: midChunked.elapsedMs,
        maxEventLoopLagMs: midChunked.maxLagMs,
        prob: `${midChunked.result.battingTeamProbability}% / ${midChunked.result.bowlingTeamProbability}%`,
      },
      full20OverChaseChunked: {
        elapsedMs: startChunked.elapsedMs,
        maxEventLoopLagMs: startChunked.maxLagMs,
        prob: `${startChunked.result.battingTeamProbability}% / ${startChunked.result.bowlingTeamProbability}%`,
      },
    },
    null,
    2
  )
);
