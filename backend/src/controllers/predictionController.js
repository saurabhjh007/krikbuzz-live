import { AppError } from '../middleware/errorMiddleware.js';
import { Match } from '../models/Match.js';
import { getLeaderboard } from '../services/leaderboardService.js';
import { getUserPredictions, submitPrediction } from '../services/predictionService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const MATCH_ID_REGEX = /^[a-z0-9][a-z0-9-_]{0,63}$/;

const validateMatchId = (rawId) => {
  const matchId = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  if (!MATCH_ID_REGEX.test(matchId)) {
    throw new AppError('Invalid match ID.', 400);
  }
  return matchId;
};

export const createPrediction = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const { innings, over, bucket } = req.body ?? {};

  const parsedInnings = Number(innings);
  const parsedOver = Number(over);
  const cleanBucket = typeof bucket === 'string' ? bucket.trim() : '';

  if (!Number.isInteger(parsedInnings) || !Number.isInteger(parsedOver)) {
    throw new AppError('Fields "innings" and "over" must be integers.', 400);
  }

  const prediction = await submitPrediction({
    matchId,
    user: req.user,
    innings: parsedInnings,
    over: parsedOver,
    bucket: cleanBucket,
  });

  res.status(201).json({ prediction });
});

export const listMyPredictions = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const predictions = await getUserPredictions(matchId, req.user.id);
  res.status(200).json({ predictions });
});

export const getMatchLeaderboard = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const leaderboard = await getLeaderboard(matchId);
  res.status(200).json({ matchId, leaderboard });
});
