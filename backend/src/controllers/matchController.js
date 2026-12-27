import { AppError } from '../middleware/errorMiddleware.js';
import { Match } from '../models/Match.js';
import { getBallsSince } from '../services/cricketEngine.js';
import { getMatchWinProbabilityAndHistory } from '../services/winProbabilityService.js';
import { getOrCreateSimulator } from '../simulator/matchSimulator.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const MATCH_ID_REGEX = /^[a-z0-9][a-z0-9-_]{0,63}$/;
const NON_NEG_INT_REGEX = /^\d+$/;

const validateMatchId = (rawId) => {
  const matchId = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  if (!MATCH_ID_REGEX.test(matchId)) {
    throw new AppError('Invalid match ID.', 400);
  }
  return matchId;
};

const formatMatchSummary = (match) => ({
  matchId: match.matchId,
  title: match.title,
  format: match.format,
  oversLimit: match.oversLimit,
  teams: {
    teamA: {
      name: match.teams.teamA.name,
      shortName: match.teams.teamA.shortName,
    },
    teamB: {
      name: match.teams.teamB.name,
      shortName: match.teams.teamB.shortName,
    },
  },
  status: match.status,
  cycle: match.cycle,
  currentInnings: match.currentInnings,
  battingTeam: match.battingTeam,
  bowlingTeam: match.bowlingTeam,
  runs: match.runs,
  wickets: match.wickets,
  legalBalls: match.legalBalls,
  overs: match.overs,
  runRate: match.runRate,
  target: match.target,
  requiredRunRate: match.requiredRunRate,
  extras: match.extras,
  inningsScores: match.inningsScores,
  lastSeq: match.lastSeq,
  result: match.result,
  updatedAt: match.updatedAt,
});

export const listMatches = asyncHandler(async (req, res) => {
  const matches = await Match.find().sort({ updatedAt: -1 }).lean();
  res.status(200).json({
    matches: matches.map(formatMatchSummary),
  });
});

export const getMatchBalls = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);

  let since = 0;
  if (req.query.since !== undefined && req.query.since !== '') {
    const rawSince = String(req.query.since).trim();
    if (!NON_NEG_INT_REGEX.test(rawSince)) {
      throw new AppError('Query parameter "since" must be a non-negative integer.', 400);
    }
    since = Number.parseInt(rawSince, 10);
  }

  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const balls = await getBallsSince(matchId, since);
  res.status(200).json({ balls });
});

export const getMatchWinProbability = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const result = await getMatchWinProbabilityAndHistory(matchId);
  if (!result) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  res.status(200).json({
    matchId,
    winProbability: result.winProbability,
    history: result.history,
  });
});

export const triggerSimulation = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const action = req.body?.action ?? 'step';

  if (!['step', 'start', 'stop'].includes(action)) {
    throw new AppError('Invalid simulation action. Allowed values: step, start, stop.', 400);
  }

  const matchExists = await Match.exists({ matchId });
  if (!matchExists && action === 'stop') {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const simulator = getOrCreateSimulator(matchId);

  if (action === 'start') {
    const started = simulator.start();
    return res.status(200).json({
      action: 'start',
      started,
      simulator: simulator.getStatus(),
    });
  }

  if (action === 'stop') {
    simulator.stop();
    return res.status(200).json({
      action: 'stop',
      simulator: simulator.getStatus(),
    });
  }

  const outcome = await simulator.stepOnce();
  return res.status(200).json({
    action: 'step',
    match: formatMatchSummary(outcome.match),
    ball: outcome.ball,
    simulator: simulator.getStatus(),
  });
});
