import { env } from '../config/env.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { WinProbabilitySnapshot } from '../models/WinProbabilitySnapshot.js';
import { BALLS_PER_OVER, MAX_WICKETS, calculateRunRate, calculateRequiredRunRate, formatOvers } from '../utils/scoreCalculator.js';

export const MODEL_TYPE = 'monte-carlo-simulation';
export const MODEL_DISCLAIMER =
  'Simulation-based estimate using documented baseline cricket outcome weights; not trained on historical match datasets.';

/**
 * Documented, uncalibrated baseline per-delivery outcome weights for limited-overs cricket.
 * Sum of probabilities = 1.00.
 *
 * Simplifications documented for model transparency:
 * - Illegal deliveries (wide, no-ball) award 1 run, do not consume a legal ball,
 *   and do not trigger wickets, extra bat runs, or free hits.
 * - Legal deliveries consume 1 legal ball; wickets award 0 runs.
 * - Individual batter/bowler skill and venue/pitch ratings are not modeled.
 */
export const DEFAULT_DELIVERY_OUTCOMES = Object.freeze([
  { key: 'wide', runs: 1, isLegal: false, isWicket: false, prob: 0.04 },
  { key: 'no-ball', runs: 1, isLegal: false, isWicket: false, prob: 0.02 },
  { key: 'wicket', runs: 0, isLegal: true, isWicket: true, prob: 0.05 },
  { key: 'dot', runs: 0, isLegal: true, isWicket: false, prob: 0.30 },
  { key: 'single', runs: 1, isLegal: true, isWicket: false, prob: 0.32 },
  { key: 'double', runs: 2, isLegal: true, isWicket: false, prob: 0.10 },
  { key: 'triple', runs: 3, isLegal: true, isWicket: false, prob: 0.02 },
  { key: 'four', runs: 4, isLegal: true, isWicket: false, prob: 0.10 },
  { key: 'six', runs: 6, isLegal: true, isWicket: false, prob: 0.05 },
]);

const MAX_ILLEGAL_STREAK_PER_LEGAL_BALL = 3;
const CHUNK_SIZE = 2500;
export const PROBABILITY_MODE = 'tie-adjusted-win-share';

/**
 * Deterministic PRNG (Mulberry32) for reproducible seeded simulations in tests.
 */
export function createSeededRng(seed = 123456789) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds cumulative distribution thresholds for fast O(k) outcome sampling,
 * optionally applying modest tailender pressure when >= 7 wickets have fallen.
 */
function buildCumulativeOutcomes(outcomes, wicketsFallen) {
  const isLowerOrder = wicketsFallen >= 7;
  const adjusted = outcomes.map((o) => {
    let p = o.prob;
    if (isLowerOrder) {
      if (o.isWicket) p *= 1.35;
      else if (o.runs >= 4) p *= 0.8;
      else if (o.runs === 0 && o.isLegal) p *= 1.1;
    }
    return { ...o, prob: p };
  });

  const total = adjusted.reduce((sum, o) => sum + o.prob, 0);
  let cumulative = 0;
  return adjusted.map((o) => {
    cumulative += o.prob / total;
    return { ...o, threshold: cumulative };
  });
}

function sampleOutcome(cdf, rng) {
  const r = rng();
  for (let i = 0; i < cdf.length - 1; i += 1) {
    if (r < cdf[i].threshold) {
      return cdf[i];
    }
  }
  return cdf[cdf.length - 1];
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function clampPct(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, round1(value)));
}

/**
 * Computes the exact upper bound on runs scoreable per remaining legal ball
 * under this simulation model's bounded illegal-streak rule.
 */
function getMaxSimulatedRunsPerLegalBall(outcomes) {
  let maxLegalRuns = 0;
  let maxIllegalRuns = 0;
  for (const outcome of outcomes) {
    if (outcome.isLegal) {
      if (outcome.runs > maxLegalRuns) maxLegalRuns = outcome.runs;
    } else if (outcome.runs > maxIllegalRuns) {
      maxIllegalRuns = outcome.runs;
    }
  }
  return maxLegalRuns + MAX_ILLEGAL_STREAK_PER_LEGAL_BALL * maxIllegalRuns;
}

/**
 * Simulates a single remaining innings from `(runs, wickets, legalBalls)` until:
 * - `target` is reached (if provided),
 * - 10 wickets fall, or
 * - `maxLegalBalls` are completed.
 */
function simulateSingleInnings({
  startRuns,
  startWickets,
  startLegalBalls,
  maxLegalBalls,
  target = null,
  earlyOrderCdf,
  tailOrderCdf,
  rng,
}) {
  let runs = startRuns;
  let wickets = startWickets;
  let legalBalls = startLegalBalls;
  let consecutiveIllegal = 0;
  let iterations = 0;
  const maxIterations = (maxLegalBalls - startLegalBalls) * (MAX_ILLEGAL_STREAK_PER_LEGAL_BALL + 1) + 10;

  while (wickets < MAX_WICKETS && legalBalls < maxLegalBalls && iterations < maxIterations) {
    iterations += 1;
    if (target !== null && runs >= target) {
      return { runs, wickets, legalBalls, outcome: 'WIN' };
    }

    const cdf = wickets >= 7 ? tailOrderCdf : earlyOrderCdf;
    const delivery = sampleOutcome(cdf, rng);

    // Guard against degenerate infinite illegal-ball loops in simulation
    if (!delivery.isLegal && consecutiveIllegal >= MAX_ILLEGAL_STREAK_PER_LEGAL_BALL) {
      legalBalls += 1;
      consecutiveIllegal = 0;
      continue;
    }

    runs += delivery.runs;
    if (delivery.isWicket) {
      wickets += 1;
    }
    if (delivery.isLegal) {
      legalBalls += 1;
      consecutiveIllegal = 0;
    } else {
      consecutiveIllegal += 1;
    }
  }

  if (target !== null) {
    if (runs >= target) return { runs, wickets, legalBalls, outcome: 'WIN' };
    if (runs === target - 1) return { runs, wickets, legalBalls, outcome: 'TIE' };
    return { runs, wickets, legalBalls, outcome: 'LOSS' };
  }

  return { runs, wickets, legalBalls, outcome: 'PROJECTED' };
}

function validateMatchInputs(state) {
  if (!state || typeof state !== 'object') {
    return 'Match state is missing.';
  }
  const { innings, runs, wickets, legalBalls, oversLimit, target } = state;
  if (innings !== 1 && innings !== 2) {
    return 'Innings must be 1 or 2.';
  }
  if (!Number.isInteger(oversLimit) || oversLimit <= 0) {
    return 'Overs limit must be a positive integer.';
  }
  if (!Number.isInteger(runs) || runs < 0) {
    return 'Runs must be a non-negative integer.';
  }
  if (!Number.isInteger(wickets) || wickets < 0 || wickets > MAX_WICKETS) {
    return 'Wickets must be between 0 and 10.';
  }
  if (!Number.isInteger(legalBalls) || legalBalls < 0 || legalBalls > oversLimit * BALLS_PER_OVER) {
    return 'Legal balls out of valid range for match overs limit.';
  }
  if (innings === 2 && (target === null || !Number.isInteger(target) || target < 1)) {
    return 'Second innings requires a valid positive target.';
  }
  return null;
}

function buildExplanationFactors(state, recentBalls = []) {
  const maxLegalBalls = state.oversLimit * BALLS_PER_OVER;
  const ballsRemaining = Math.max(0, maxLegalBalls - state.legalBalls);
  const wicketsRemaining = Math.max(0, MAX_WICKETS - state.wickets);
  const crr = calculateRunRate(state.runs, state.legalBalls);

  const factors = [
    {
      label: 'Wickets in hand',
      value: `${wicketsRemaining}/10`,
      impact: wicketsRemaining >= 6 ? 'positive' : wicketsRemaining <= 3 ? 'negative' : 'neutral',
    },
    {
      label: 'Balls remaining',
      value: `${ballsRemaining}`,
      impact: ballsRemaining >= 36 ? 'neutral' : 'pressure',
    },
  ];

  if (state.innings === 2 && state.target) {
    const runsRemaining = Math.max(0, state.target - state.runs);
    const rrr = calculateRequiredRunRate(state.target, state.runs, state.legalBalls, state.oversLimit);
    factors.unshift({
      label: 'Runs needed',
      value: `${runsRemaining} off ${ballsRemaining}b`,
      impact: rrr !== null && rrr <= 7.5 ? 'positive' : rrr !== null && rrr >= 11 ? 'negative' : 'neutral',
    });
    if (rrr !== null) {
      factors.push({
        label: 'CRR vs RRR',
        value: `${crr.toFixed(2)} vs ${rrr.toFixed(2)}`,
        impact: crr >= rrr ? 'positive' : 'negative',
      });
    }
  } else {
    factors.unshift({
      label: 'Current Run Rate',
      value: `${crr.toFixed(2)}`,
      impact: crr >= 8 ? 'positive' : 'neutral',
    });
  }

  if (recentBalls.length > 0) {
    const lastSix = recentBalls.slice(-6);
    const recentRuns = lastSix.reduce((s, b) => s + (b.runs || 0), 0);
    const recentWickets = lastSix.filter((b) => b.isWicket).length;
    factors.push({
      label: 'Last 6 balls',
      value: `${recentRuns} runs${recentWickets ? `, ${recentWickets}W` : ''}`,
      impact: recentWickets > 0 ? 'negative' : recentRuns >= 10 ? 'positive' : 'neutral',
    });
  }

  return factors;
}

export function buildFallbackExplanation(result) {
  if (!result.available) {
    if (result.projectedScore !== null && result.projectedScore !== undefined) {
      return `${result.battingTeam} are ${result.currentScore} (${result.overs} ov) in the 1st innings. Win probability is unavailable until a target is set; baseline simulation projects ~${result.projectedScore} runs.`;
    }
    return result.unavailableReason || 'Win probability is currently unavailable for this match state.';
  }

  if (result.status === 'TIE') {
    return `Scores finished level at ${result.runs}/${result.wickets} against target ${result.target} — match tied (50% / 50% split).`;
  }

  if (result.status === 'DECIDED') {
    if (result.battingTeamProbability === 100) {
      return `${result.battingTeam} reached the target of ${result.target} (${result.currentScore}) to seal victory.`;
    }
    return `${result.bowlingTeam} defended ${result.target - 1} (${result.battingTeam} finished on ${result.currentScore}).`;
  }

  const fav =
    result.battingTeamProbability >= result.bowlingTeamProbability
      ? `${result.battingTeam} (${result.battingTeamProbability}%)`
      : `${result.bowlingTeam} (${result.bowlingTeamProbability}%)`;

  const rrrText =
    result.requiredRunRate !== null && result.requiredRunRate !== undefined
      ? ` at RRR ${result.requiredRunRate.toFixed(2)}`
      : '';

  return `${fav} lead the simulation. ${result.battingTeam} need ${result.runsRemaining} run(s) from ${result.ballsRemaining} legal ball(s) with ${result.wicketsRemaining} wicket(s) in hand${rrrText}.`;
}

/**
 * Computes win probability using a Monte Carlo chase simulation (or deterministic resolution
 * for decided/completed/invalid/first-innings states).
 *
 * Yielding mode (`yieldEveryChunk = true`) prevents long simulations from blocking the Node event loop.
 */
export async function computeWinProbability(
  matchState,
  {
    simulationCount = env.winProbSimulations || 10000,
    deliveryOutcomes = DEFAULT_DELIVERY_OUTCOMES,
    rng = null,
    seed = null,
    recentBalls = [],
    yieldEveryChunk = false,
  } = {}
) {
  const effectiveSims = Math.max(100, Math.min(Math.trunc(simulationCount || 10000), 100000));
  const validationError = validateMatchInputs(matchState);

  if (validationError) {
    const invalidResult = {
      available: false,
      status: 'UNAVAILABLE_INVALID_STATE',
      unavailableReason: validationError,
      modelType: MODEL_TYPE,
      simulationCount: 0,
      isHistoricalModel: false,
      disclaimer: MODEL_DISCLAIMER,
      matchId: matchState?.matchId || null,
      cycle: matchState?.cycle || 1,
      seq: matchState?.seq ?? matchState?.lastSeq ?? 0,
      innings: matchState?.innings ?? null,
      battingTeam: matchState?.battingTeam || 'Team A',
      bowlingTeam: matchState?.bowlingTeam || 'Team B',
      battingTeamProbability: null,
      bowlingTeamProbability: null,
      tieProbability: null,
      currentScore: '0/0',
      overs: '0.0',
      target: null,
      runsRemaining: null,
      ballsRemaining: null,
      wicketsRemaining: null,
      currentRunRate: 0,
      requiredRunRate: null,
      projectedScore: null,
      explanationFactors: [],
      explanationSource: 'fallback',
      calculatedAt: new Date().toISOString(),
    };
    invalidResult.explanation = buildFallbackExplanation(invalidResult);
    return invalidResult;
  }

  const {
    matchId = null,
    cycle = 1,
    seq = 0,
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    oversLimit,
    target = null,
    status = 'LIVE',
  } = matchState;

  const maxLegalBalls = oversLimit * BALLS_PER_OVER;
  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  const wicketsRemaining = Math.max(0, MAX_WICKETS - wickets);
  const currentRunRate = calculateRunRate(runs, legalBalls);
  const overs = formatOvers(legalBalls);
  const currentScore = `${runs}/${wickets}`;
  const explanationFactors = buildExplanationFactors(matchState, recentBalls);

  const effectiveRng = rng || (seed !== null ? createSeededRng(seed) : Math.random);
  const earlyOrderCdf = buildCumulativeOutcomes(deliveryOutcomes, 0);
  const tailOrderCdf = buildCumulativeOutcomes(deliveryOutcomes, 7);

  // First innings: no target exists yet -> return honest unavailable state for win probability
  // alongside a simulation-based first-innings total projection.
  if (innings === 1) {
    let projectedScore = runs;
    if (status !== 'COMPLETED' && wickets < MAX_WICKETS && ballsRemaining > 0) {
      const projectionRuns = Math.min(effectiveSims, 2000);
      let sumTotals = 0;
      for (let i = 0; i < projectionRuns; i += 1) {
        const sim = simulateSingleInnings({
          startRuns: runs,
          startWickets: wickets,
          startLegalBalls: legalBalls,
          maxLegalBalls,
          target: null,
          earlyOrderCdf,
          tailOrderCdf,
          rng: effectiveRng,
        });
        sumTotals += sim.runs;
      }
      projectedScore = Math.round(sumTotals / projectionRuns);
    }

    const firstInningsResult = {
      available: false,
      status: 'UNAVAILABLE_FIRST_INNINGS',
      unavailableReason:
        'Win probability is unavailable during the 1st innings because no target has been set and no validated historical par-score dataset is loaded.',
      modelType: MODEL_TYPE,
      simulationCount: 0,
      isHistoricalModel: false,
      disclaimer: MODEL_DISCLAIMER,
      matchId,
      cycle,
      seq,
      innings,
      battingTeam,
      bowlingTeam,
      battingTeamProbability: null,
      bowlingTeamProbability: null,
      tieProbability: null,
      runs,
      wickets,
      currentScore,
      overs,
      target: null,
      runsRemaining: null,
      ballsRemaining,
      wicketsRemaining,
      currentRunRate,
      requiredRunRate: null,
      projectedScore,
      explanationFactors,
      explanationSource: 'fallback',
      calculatedAt: new Date().toISOString(),
    };
    firstInningsResult.explanation = buildFallbackExplanation(firstInningsResult);
    return firstInningsResult;
  }

  // Second-innings chase
  const runsRemaining = Math.max(0, target - runs);
  const requiredRunRate = calculateRequiredRunRate(target, runs, legalBalls, oversLimit);

  const buildChaseResponse = ({
    chaseStatus,
    battingWinPct,
    tiePct = 0,
    simsRun = 0,
  }) => {
    const cleanBatWin = clampPct(battingWinPct);
    const cleanTie = Math.min(clampPct(tiePct), round1(Math.max(0, 100 - cleanBatWin)));
    const cleanBowlWin = round1(Math.max(0, 100 - cleanBatWin - cleanTie));

    // Tie-adjusted win share (wins + 0.5 * ties) keeps two-team probabilities summing strictly to 100
    const clampedBat = clampPct(cleanBatWin + cleanTie * 0.5);
    const clampedBowl = round1(100 - clampedBat);

    const payload = {
      available: true,
      status: chaseStatus,
      unavailableReason: null,
      modelType: MODEL_TYPE,
      probabilityMode: PROBABILITY_MODE,
      simulationCount: simsRun,
      isHistoricalModel: false,
      disclaimer: MODEL_DISCLAIMER,
      matchId,
      cycle,
      seq,
      innings,
      battingTeam,
      bowlingTeam,
      battingTeamProbability: clampedBat,
      bowlingTeamProbability: clampedBowl,
      tieProbability: cleanTie,
      outcomes: {
        battingWin: cleanBatWin,
        bowlingWin: cleanBowlWin,
        tie: cleanTie,
      },
      runs,
      wickets,
      currentScore,
      overs,
      target,
      runsRemaining,
      ballsRemaining,
      wicketsRemaining,
      currentRunRate,
      requiredRunRate,
      projectedScore: null,
      explanationFactors,
      explanationSource: 'fallback',
      calculatedAt: new Date().toISOString(),
    };
    payload.explanation = buildFallbackExplanation(payload);
    return payload;
  };

  // Deterministic edge cases (target reached, all-out, no balls left, completed match)
  if (runs >= target) {
    return buildChaseResponse({
      chaseStatus: 'DECIDED',
      battingWinPct: 100,
      bowlingWinPct: 0,
      tiePct: 0,
    });
  }

  const inningsEnded = status === 'COMPLETED' || wickets >= MAX_WICKETS || ballsRemaining === 0;
  if (inningsEnded) {
    if (runs === target - 1) {
      return buildChaseResponse({
        chaseStatus: 'TIE',
        battingWinPct: 0,
        bowlingWinPct: 0,
        tiePct: 100,
      });
    }
    return buildChaseResponse({
      chaseStatus: 'DECIDED',
      battingWinPct: 0,
      bowlingWinPct: 100,
      tiePct: 0,
    });
  }

  // Exact upper bound of the simulation model (never used as an expected scoring rate)
  const maxSimulatedRunsRemaining = ballsRemaining * getMaxSimulatedRunsPerLegalBall(deliveryOutcomes);
  if (runsRemaining > maxSimulatedRunsRemaining) {
    return buildChaseResponse({
      chaseStatus: 'DECIDED',
      battingWinPct: 0,
      bowlingWinPct: 100,
      tiePct: 0,
      simsRun: 0,
    });
  }

  let wins = 0;
  let ties = 0;
  let losses = 0;

  for (let i = 0; i < effectiveSims; i += 1) {
    const sim = simulateSingleInnings({
      startRuns: runs,
      startWickets: wickets,
      startLegalBalls: legalBalls,
      maxLegalBalls,
      target,
      earlyOrderCdf,
      tailOrderCdf,
      rng: effectiveRng,
    });

    if (sim.outcome === 'WIN') wins += 1;
    else if (sim.outcome === 'TIE') ties += 1;
    else losses += 1;

    if (yieldEveryChunk && (i + 1) % CHUNK_SIZE === 0 && i + 1 < effectiveSims) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  }

  return buildChaseResponse({
    chaseStatus: 'LIVE_CHASE',
    battingWinPct: (wins / effectiveSims) * 100,
    bowlingWinPct: (losses / effectiveSims) * 100,
    tiePct: (ties / effectiveSims) * 100,
    simsRun: effectiveSims,
  });
}

// Per-match cache & in-flight deduplication to avoid redundant recalculations
const latestCache = new Map();
const inFlightByStateKey = new Map();

const stateCacheKey = (matchId, cycle, seq) => `${matchId}:${cycle}:${seq}`;

export function clearWinProbabilityCache(matchId = null) {
  if (!matchId) {
    latestCache.clear();
    inFlightByStateKey.clear();
    return;
  }
  const normalized = matchId.trim().toLowerCase();
  latestCache.delete(normalized);
  for (const key of inFlightByStateKey.keys()) {
    if (key.startsWith(`${normalized}:`)) {
      inFlightByStateKey.delete(key);
    }
  }
}

export function getCachedWinProbability(matchId) {
  return latestCache.get(matchId.trim().toLowerCase()) || null;
}

export function updateCachedWinProbability(matchId, prediction) {
  latestCache.set(matchId.trim().toLowerCase(), prediction);
}

/**
 * Calculates (with deduplication & caching) and persists a win probability snapshot
 * for the current match state.
 */
export async function calculateAndStoreMatchWinProbability(
  matchDoc,
  { recentBalls = null, yieldEveryChunk = true, simulationCount = env.winProbSimulations } = {}
) {
  const normalizedId = matchDoc.matchId.trim().toLowerCase();
  const cycle = matchDoc.cycle || 1;
  const seq = matchDoc.lastSeq || 0;
  const key = stateCacheKey(normalizedId, cycle, seq);

  const cached = latestCache.get(normalizedId);
  if (cached && cached.cycle === cycle && cached.seq === seq) {
    return cached;
  }

  if (inFlightByStateKey.has(key)) {
    return inFlightByStateKey.get(key);
  }

  const work = (async () => {
    const balls =
      recentBalls ||
      (await Ball.find({ matchId: normalizedId, cycle, innings: matchDoc.currentInnings })
        .sort({ seq: -1 })
        .limit(12)
        .lean()
        .then((rows) => rows.reverse()));

    const prediction = await computeWinProbability(
      {
        matchId: normalizedId,
        cycle,
        seq,
        innings: matchDoc.currentInnings,
        battingTeam: matchDoc.battingTeam,
        bowlingTeam: matchDoc.bowlingTeam,
        runs: matchDoc.runs,
        wickets: matchDoc.wickets,
        legalBalls: matchDoc.legalBalls,
        oversLimit: matchDoc.oversLimit,
        target: matchDoc.target,
        status: matchDoc.status,
      },
      {
        simulationCount,
        recentBalls: balls,
        yieldEveryChunk,
      }
    );

    await WinProbabilitySnapshot.findOneAndUpdate(
      { matchId: normalizedId, cycle, seq },
      {
        $set: {
          innings: prediction.innings,
          overs: prediction.overs,
          score: prediction.currentScore,
          battingTeam: prediction.battingTeam,
          bowlingTeam: prediction.bowlingTeam,
          available: prediction.available,
          status: prediction.status,
          unavailableReason: prediction.unavailableReason,
          battingTeamProbability: prediction.battingTeamProbability,
          bowlingTeamProbability: prediction.bowlingTeamProbability,
          tieProbability: prediction.tieProbability,
          outcomes: prediction.outcomes || null,
          probabilityMode: prediction.probabilityMode || null,
          target: prediction.target,
          projectedScore: prediction.projectedScore,
          explanation: prediction.explanation,
          explanationSource: prediction.explanationSource,
          explanationFactors: prediction.explanationFactors,
          calculatedAt: new Date(prediction.calculatedAt),
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    // Never allow a slower older calculation to overwrite a newer snapshot in cache
    const currentCached = latestCache.get(normalizedId);
    if (
      !currentCached ||
      cycle > currentCached.cycle ||
      (cycle === currentCached.cycle && seq >= currentCached.seq)
    ) {
      latestCache.set(normalizedId, prediction);
    }
    return prediction;
  })();

  inFlightByStateKey.set(key, work);
  try {
    return await work;
  } finally {
    inFlightByStateKey.delete(key);
  }
}

/**
 * Fetches latest stored win probability + actual historical snapshots for the current cycle.
 */
export async function getMatchWinProbabilityAndHistory(matchId) {
  const normalizedId = matchId.trim().toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId }).lean();
  if (!match) {
    return null;
  }

  const cycle = match.cycle || 1;
  const seq = match.lastSeq || 0;

  let latest = latestCache.get(normalizedId);
  if (!latest || latest.cycle !== cycle || latest.seq !== seq) {
    const existingDoc = await WinProbabilitySnapshot.findOne({
      matchId: normalizedId,
      cycle,
      seq,
    }).lean();

    if (existingDoc) {
      latest = {
        available: existingDoc.available,
        status: existingDoc.status,
        unavailableReason: existingDoc.unavailableReason || null,
        modelType: MODEL_TYPE,
        probabilityMode: existingDoc.probabilityMode || (existingDoc.available ? PROBABILITY_MODE : null),
        simulationCount: existingDoc.available ? env.winProbSimulations : 0,
        isHistoricalModel: false,
        disclaimer: MODEL_DISCLAIMER,
        matchId: normalizedId,
        cycle,
        seq: existingDoc.seq,
        innings: existingDoc.innings,
        battingTeam: existingDoc.battingTeam,
        bowlingTeam: existingDoc.bowlingTeam,
        battingTeamProbability: existingDoc.battingTeamProbability,
        bowlingTeamProbability: existingDoc.bowlingTeamProbability,
        tieProbability: existingDoc.tieProbability,
        outcomes: existingDoc.outcomes || null,
        currentScore: existingDoc.score,
        overs: existingDoc.overs,
        target: existingDoc.target,
        projectedScore: existingDoc.projectedScore,
        runsRemaining:
          existingDoc.target !== null && existingDoc.target !== undefined
            ? Math.max(0, existingDoc.target - match.runs)
            : null,
        ballsRemaining: Math.max(0, match.oversLimit * BALLS_PER_OVER - match.legalBalls),
        wicketsRemaining: Math.max(0, MAX_WICKETS - match.wickets),
        currentRunRate: match.runRate,
        requiredRunRate: match.requiredRunRate,
        explanation: existingDoc.explanation,
        explanationSource: existingDoc.explanationSource,
        explanationFactors: existingDoc.explanationFactors || [],
        calculatedAt: existingDoc.calculatedAt?.toISOString?.() || new Date().toISOString(),
      };
      latestCache.set(normalizedId, latest);
    } else {
      latest = await calculateAndStoreMatchWinProbability(match);
    }
  }

  const historyDocs = await WinProbabilitySnapshot.find({
    matchId: normalizedId,
    cycle,
    available: true,
  })
    .sort({ seq: 1 })
    .select('seq innings overs score battingTeam bowlingTeam battingTeamProbability bowlingTeamProbability calculatedAt')
    .lean();

  const history = historyDocs.map((doc) => ({
    seq: doc.seq,
    innings: doc.innings,
    overs: doc.overs,
    score: doc.score,
    battingTeam: doc.battingTeam,
    bowlingTeam: doc.bowlingTeam,
    battingTeamProbability: doc.battingTeamProbability,
    bowlingTeamProbability: doc.bowlingTeamProbability,
    calculatedAt: doc.calculatedAt,
  }));

  return { winProbability: latest, history };
}
