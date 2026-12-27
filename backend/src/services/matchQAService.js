import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { calculateMatchScore } from '../utils/scoreCalculator.js';
import { getAIClient } from './aiClient.js';
import { GeminiRateLimitError, invokeWithLimiter } from './geminiRateLimiter.js';
import { buildFallbackExplanation } from './winProbabilityService.js';

const UNAVAILABLE_MESSAGE =
  'That information is unavailable in the stored match data. I can answer questions about the current score, wickets, overs, run rate, batters, bowlers, extras, and recent overs.';

/**
 * Computes every authoritative match statistic in backend code from persisted MongoDB records.
 * Gemini never performs math or invents numbers; it receives only this verified snapshot.
 */
export async function buildVerifiedMatchContext(matchId) {
  const normalizedId = matchId.trim().toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId }).lean();
  if (!match) {
    return null;
  }

  const cycle = match.cycle || 1;
  const balls = await Ball.find({ matchId: normalizedId, cycle })
    .sort({ seq: 1 })
    .lean();

  const score = calculateMatchScore(balls, {
    teamAName: match.teams.teamA.name,
    teamBName: match.teams.teamB.name,
    oversLimit: match.oversLimit,
  });

  const activeDetails = score.inningsDetails[score.currentInnings];
  const allBatters = [
    ...score.inningsDetails[1].batters.map((b) => ({ ...b, innings: 1, team: match.teams.teamA.name })),
    ...score.inningsDetails[2].batters.map((b) => ({ ...b, innings: 2, team: match.teams.teamB.name })),
  ];
  const allBowlers = [
    ...score.inningsDetails[1].bowlers.map((b) => ({ ...b, innings: 1, team: match.teams.teamB.name })),
    ...score.inningsDetails[2].bowlers.map((b) => ({ ...b, innings: 2, team: match.teams.teamA.name })),
  ];

  // Build per-over breakdown for current innings
  const activeBalls = balls.filter((b) => b.innings === score.currentInnings);
  const oversMap = new Map();
  for (const ball of activeBalls) {
    if (!oversMap.has(ball.over)) {
      oversMap.set(ball.over, {
        over: ball.over,
        displayOver: ball.over + 1,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: ball.bowler,
        deliveries: [],
      });
    }
    const entry = oversMap.get(ball.over);
    entry.runs += ball.runs;
    if (ball.isWicket) entry.wickets += 1;
    if (ball.isLegalDelivery) entry.legalBalls += 1;
    entry.deliveries.push({
      seq: ball.seq,
      ball: ball.ball,
      result: ball.result,
      runs: ball.runs,
      isWicket: ball.isWicket,
      isLegalDelivery: ball.isLegalDelivery,
      commentary: ball.commentary,
    });
  }

  const overSummaries = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);
  const completedOvers = overSummaries.filter((o) => o.legalBalls >= 6);
  const lastCompletedOver = completedOvers.length > 0 ? completedOvers[completedOvers.length - 1] : null;
  const lastActiveOver = overSummaries.length > 0 ? overSummaries[overSummaries.length - 1] : null;

  const topBatter =
    allBatters.length > 0
      ? [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0]
      : null;
  const topBowler =
    allBowlers.length > 0
      ? [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0]
      : null;

  const simState = match.simulationState || {};
  const activeBatterNames = [simState.striker, simState.nonStriker].filter(Boolean);
  const currentBatters = activeBatterNames.map((name) => {
    const stats = activeDetails.batters.find((b) => b.name === name);
    return stats || { name, runs: 0, balls: 0, fours: 0, sixes: 0, strikeRate: 0, isOut: false };
  });
  const currentBowler = simState.bowler
    ? activeDetails.bowlers.find((b) => b.name === simState.bowler) || {
        name: simState.bowler,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
      }
    : null;

  return {
    matchId: match.matchId,
    cycle,
    lastSeq: match.lastSeq || 0,
    title: match.title,
    format: match.format,
    oversLimit: match.oversLimit,
    status: score.status,
    result: score.result,
    currentInnings: score.currentInnings,
    battingTeam: score.battingTeam,
    bowlingTeam: score.bowlingTeam,
    runs: score.runs,
    wickets: score.wickets,
    legalBalls: score.legalBalls,
    overs: score.overs,
    runRate: score.runRate,
    target: score.target,
    requiredRunRate: score.requiredRunRate,
    extras: score.extras,
    inningsScores: score.inningsScores,
    totalBallsRecorded: balls.length,
    currentBatters,
    currentBowler,
    topBatter,
    topBowler,
    lastCompletedOver,
    latestOver: lastActiveOver,
    overSummaries,
    activeBatters: activeDetails.batters,
    activeBowlers: activeDetails.bowlers,
    inningsDetails: score.inningsDetails,
  };
}

/**
 * Grounded deterministic Q&A responder using ONLY verified backend statistics.
 * Guarantees accuracy and hallucination-free refusals even when Gemini is unavailable.
 */
export function answerQuestionFromContext(question, ctx) {
  const q = String(question || '').trim().toLowerCase();

  if (ctx.totalBallsRecorded === 0 && !/(who is batting|teams|status|score)/.test(q)) {
    return 'No deliveries have been bowled yet in this match, so live match statistics are not available yet.';
  }

  if (/((who|which).*(most runs|top scorer|highest scorer|leading run))/.test(q)) {
    if (!ctx.topBatter) return 'No batting statistics are available yet.';
    return `${ctx.topBatter.name} (${ctx.topBatter.team}) has scored the most runs: ${ctx.topBatter.runs} off ${ctx.topBatter.balls} ball(s) (${ctx.topBatter.fours} fours, ${ctx.topBatter.sixes} sixes, SR ${ctx.topBatter.strikeRate}).`;
  }

  if (/((who|which).*(most wickets|top bowler|best bowler|leading wicket))/.test(q)) {
    if (!ctx.topBowler) return 'No bowling statistics are available yet.';
    return `${ctx.topBowler.name} (${ctx.topBowler.team}) leads the wicket takers with ${ctx.topBowler.wickets} wicket(s) for ${ctx.topBowler.runsConceded} runs in ${ctx.topBowler.overs} overs (econ ${ctx.topBowler.economy}).`;
  }

  if (/(last over|previous over|recent over|what happened.*over|runs.*over)/.test(q)) {
    const targetOver = ctx.lastCompletedOver || ctx.latestOver;
    if (!targetOver) return 'No over data is available yet.';
    const label = ctx.lastCompletedOver ? `Over ${targetOver.displayOver}` : `Current over ${targetOver.displayOver}`;
    const seq = targetOver.deliveries.map((d) => d.result).join(' ');
    return `${label} (${targetOver.bowler}) produced ${targetOver.runs} run(s) and ${targetOver.wickets} wicket(s). Ball sequence: ${seq}.`;
  }

  if (/(who is batting|on strike|at the crease|current batter|batters)/.test(q)) {
    if (!ctx.currentBatters.length) return 'No batters are currently recorded at the crease.';
    const details = ctx.currentBatters
      .map((b) => `${b.name} (${b.runs} off ${b.balls})`)
      .join(' and ');
    return `${ctx.battingTeam} are batting with ${details} at the crease.`;
  }

  if (/(who is bowling|current bowler|bowling now)/.test(q)) {
    if (!ctx.currentBowler) return 'No current bowler is recorded yet.';
    return `${ctx.currentBowler.name} is currently bowling for ${ctx.bowlingTeam} (${ctx.currentBowler.wickets}/${ctx.currentBowler.runsConceded} in ${ctx.currentBowler.overs} overs).`;
  }

  if (/(required run rate|rrr|target|need to win)/.test(q)) {
    if (ctx.target === null) {
      return `No target has been set yet; ${ctx.battingTeam} are in innings 1 on ${ctx.runs}/${ctx.wickets} (${ctx.overs} ov).`;
    }
    const needed = Math.max(0, ctx.target - ctx.runs);
    const rrrText = ctx.requiredRunRate !== null ? `${ctx.requiredRunRate}` : 'N/A';
    return `${ctx.battingTeam} are chasing a target of ${ctx.target}, needing ${needed} more run(s) with a required run rate of ${rrrText}.`;
  }

  if (/(current run rate|run rate|\bcrr\b)/.test(q)) {
    return `The current run rate for ${ctx.battingTeam} is ${ctx.runRate} (${ctx.runs}/${ctx.wickets} in ${ctx.overs} overs).`;
  }

  if (/(how many wickets|wickets)/.test(q)) {
    return `${ctx.wickets} wicket(s) have fallen for ${ctx.battingTeam} in innings ${ctx.currentInnings} (${ctx.runs}/${ctx.wickets} after ${ctx.overs} overs).`;
  }

  if (/(extras|wides|no[- ]?balls|byes|leg[- ]?byes)/.test(q)) {
    const e = ctx.extras;
    return `${ctx.battingTeam} have ${e.total} extra(s): ${e.wides} wide(s), ${e.noBalls} no-ball(s), ${e.byes} bye(s), ${e.legByes} leg-bye(s), ${e.penalties} penalty run(s).`;
  }

  if (/(current score|what is the score|how many runs|score|overs)/.test(q)) {
    const base = `${ctx.battingTeam} are ${ctx.runs}/${ctx.wickets} in ${ctx.overs} overs (RR ${ctx.runRate}) against ${ctx.bowlingTeam}.`;
    return ctx.target ? `${base} Target: ${ctx.target}.` : base;
  }

  if (/\b(match status|current status|match result|who won (this|the) match|match summary|summary)\b/.test(q)) {
    if (ctx.status === 'COMPLETED' && ctx.result) {
      return `Match completed: ${ctx.result}.`;
    }
    return `${ctx.title} is ${ctx.status}: ${ctx.battingTeam} ${ctx.runs}/${ctx.wickets} in ${ctx.overs} overs (RR ${ctx.runRate}).`;
  }

  return UNAVAILABLE_MESSAGE;
}

/**
 * Answers user questions grounded strictly in verified MongoDB match statistics.
 */
export async function askTheMatch({
  matchId,
  question,
  aiClient = getAIClient(),
  rateLimiter = null,
}) {
  const ctx = await buildVerifiedMatchContext(matchId);
  if (!ctx) {
    return null;
  }

  // Send compact verified context (never full raw ball history if huge)
  const promptContext = {
    title: ctx.title,
    status: ctx.status,
    result: ctx.result,
    innings: ctx.currentInnings,
    battingTeam: ctx.battingTeam,
    bowlingTeam: ctx.bowlingTeam,
    runs: ctx.runs,
    wickets: ctx.wickets,
    overs: ctx.overs,
    legalBalls: ctx.legalBalls,
    runRate: ctx.runRate,
    target: ctx.target,
    requiredRunRate: ctx.requiredRunRate,
    extras: ctx.extras,
    inningsScores: ctx.inningsScores,
    currentBatters: ctx.currentBatters,
    currentBowler: ctx.currentBowler,
    topBatter: ctx.topBatter,
    topBowler: ctx.topBowler,
    lastCompletedOver: ctx.lastCompletedOver,
    latestOver: ctx.latestOver,
  };

  if (aiClient?.isAvailable()) {
    const normQ = String(question || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const dedupeKey = `ask:${ctx.matchId}:${ctx.cycle || 1}:${ctx.lastSeq || 0}:${normQ}`;
    try {
      const answer = await invokeWithLimiter(
        aiClient,
        {
          systemInstruction:
            'You are Krikbuzz Live Match AI. Answer the user question concisely (1-3 sentences) using ONLY the verified JSON match context provided. Never invent, extrapolate, or calculate new statistics. If the question cannot be answered strictly from the provided JSON context (including future predictions or outside trivia), reply: "That information is unavailable in the stored match data."',
          prompt: `Verified match context JSON:\n${JSON.stringify(promptContext)}\n\nQuestion: ${question}`,
          temperature: 0.1,
          maxOutputTokens: 160,
          timeoutMs: 4500,
        },
        { dedupeKey, priority: 'interactive', rateLimiter }
      );

      return { answer, source: 'gemini', rateLimited: false };
    } catch (error) {
      const rateLimited = error instanceof GeminiRateLimitError;
      console.warn(
        `[ask-match] Using deterministic fallback (${rateLimited ? 'rate-limited' : error.message}).`
      );
      const groundedAnswer = answerQuestionFromContext(question, ctx);
      return {
        answer: rateLimited
          ? `${groundedAnswer} (Live AI is temporarily rate-limited; answered from verified match stats.)`
          : groundedAnswer,
        source: 'fallback',
        rateLimited,
      };
    }
  }

  return {
    answer: answerQuestionFromContext(question, ctx),
    source: 'fallback',
    rateLimited: false,
  };
}

/**
 * Generates a concise innings/match summary grounded strictly in verified stats.
 */
export async function generateInningsSummary({
  matchId,
  aiClient = getAIClient(),
  rateLimiter = null,
}) {
  const ctx = await buildVerifiedMatchContext(matchId);
  if (!ctx) {
    return null;
  }

  const fallbackSummary =
    ctx.totalBallsRecorded === 0
      ? `${ctx.title} is live and waiting for the opening delivery.`
      : `${ctx.battingTeam} stand at ${ctx.runs}/${ctx.wickets} after ${ctx.overs} overs (RR ${ctx.runRate}).` +
        (ctx.topBatter ? ` Top scorer: ${ctx.topBatter.name} (${ctx.topBatter.runs} off ${ctx.topBatter.balls}).` : '') +
        (ctx.topBowler ? ` Leading bowler: ${ctx.topBowler.name} (${ctx.topBowler.wickets}/${ctx.topBowler.runsConceded}).` : '') +
        (ctx.target ? ` Target: ${ctx.target} (RRR ${ctx.requiredRunRate ?? 'N/A'}).` : '');

  if (aiClient?.isAvailable() && ctx.totalBallsRecorded > 0) {
    const dedupeKey = `summary:${ctx.matchId}:${ctx.cycle || 1}:${ctx.lastSeq || 0}`;
    try {
      const summary = await invokeWithLimiter(
        aiClient,
        {
          systemInstruction:
            'Summarize the current cricket match state in 2 crisp sentences using ONLY the verified JSON statistics provided. Do not invent facts or stats.',
          prompt: JSON.stringify({
            title: ctx.title,
            status: ctx.status,
            battingTeam: ctx.battingTeam,
            runs: ctx.runs,
            wickets: ctx.wickets,
            overs: ctx.overs,
            runRate: ctx.runRate,
            target: ctx.target,
            requiredRunRate: ctx.requiredRunRate,
            topBatter: ctx.topBatter,
            topBowler: ctx.topBowler,
            lastCompletedOver: ctx.lastCompletedOver,
          }),
          temperature: 0.3,
          maxOutputTokens: 120,
          timeoutMs: 4500,
        },
        { dedupeKey, priority: 'background', rateLimiter }
      );
      return { summary, source: 'gemini' };
    } catch (error) {
      console.warn('[ai-summary] Using fallback:', error.message);
    }
  }

  return { summary: fallbackSummary, source: 'fallback' };
}

/**
 * Uses Gemini asynchronously to explain the calculated win probability in plain cricket terms.
 * Never alters numerical probabilities and falls back cleanly if Gemini is unavailable.
 */
export async function generateWinProbabilityExplanation({
  prediction,
  previousPrediction = null,
  lastBall = null,
  aiClient = getAIClient(),
  rateLimiter = null,
}) {
  const fallback = buildFallbackExplanation(prediction);
  if (!prediction || !aiClient?.isAvailable()) {
    return { explanation: fallback, source: 'fallback' };
  }

  const prevPct =
    previousPrediction?.available && prediction.available
      ? previousPrediction.battingTeamProbability
      : null;
  const probDelta =
    prevPct !== null && prediction.available
      ? Math.round((prediction.battingTeamProbability - prevPct) * 10) / 10
      : null;

  const verifiedContext = {
    available: prediction.available,
    status: prediction.status,
    innings: prediction.innings,
    battingTeam: prediction.battingTeam,
    bowlingTeam: prediction.bowlingTeam,
    battingTeamProbability: prediction.battingTeamProbability,
    bowlingTeamProbability: prediction.bowlingTeamProbability,
    previousBattingProbability: prevPct,
    probabilityDelta: probDelta,
    currentScore: prediction.currentScore,
    overs: prediction.overs,
    target: prediction.target,
    runsRemaining: prediction.runsRemaining,
    ballsRemaining: prediction.ballsRemaining,
    wicketsRemaining: prediction.wicketsRemaining,
    currentRunRate: prediction.currentRunRate,
    requiredRunRate: prediction.requiredRunRate,
    projectedScore: prediction.projectedScore,
    factors: prediction.explanationFactors,
    lastDelivery: lastBall
      ? {
          result: lastBall.result,
          runs: lastBall.runs,
          isWicket: lastBall.isWicket,
          extraType: lastBall.extraType,
        }
      : null,
  };

  const dedupeKey = `winprob-explain:${prediction.matchId}:${prediction.cycle || 1}:${prediction.seq || 0}`;

  try {
    const explanation = await invokeWithLimiter(
      aiClient,
      {
        systemInstruction:
          'You are Krikbuzz Live Match AI. Explain in 1-2 concise sentences why the win probability stands at these exact percentages or shifted, using ONLY the verified JSON context and factors provided. NEVER alter or recalculate the supplied percentages, and NEVER invent player stats or match events.',
        prompt: `Verified win probability context:\n${JSON.stringify(verifiedContext)}`,
        temperature: 0.2,
        maxOutputTokens: 110,
        timeoutMs: 3500,
      },
      { dedupeKey, priority: 'background', useCache: false, rateLimiter }
    );
    return { explanation, source: 'gemini' };
  } catch (error) {
    console.warn('[win-prob-ai] Using fallback explanation:', error.message);
    return { explanation: fallback, source: 'fallback' };
  }
}

