import { AppError } from '../middleware/errorMiddleware.js';
import {
  askTheMatch,
  buildVerifiedMatchContext,
  generateInningsSummary,
} from '../services/matchQAService.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const MATCH_ID_REGEX = /^[a-z0-9][a-z0-9-_]{0,63}$/;

const validateMatchId = (rawId) => {
  const matchId = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
  if (!MATCH_ID_REGEX.test(matchId)) {
    throw new AppError('Invalid match ID.', 400);
  }
  return matchId;
};

export const askMatchQuestion = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';

  if (!question) {
    throw new AppError('Question is required.', 400);
  }
  if (question.length > 400) {
    throw new AppError('Question must not exceed 400 characters.', 400);
  }

  const result = await askTheMatch({ matchId, question });
  if (!result) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  res.setHeader('X-AI-Source', result.source);
  if (result.rateLimited) {
    res.setHeader('X-AI-Rate-Limited', 'true');
  }
  res.status(200).json({ answer: result.answer });
});

export const getMatchDetails = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const context = await buildVerifiedMatchContext(matchId);
  if (!context) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  res.status(200).json({ match: context });
});

export const getMatchSummary = asyncHandler(async (req, res) => {
  const matchId = validateMatchId(req.params.id);
  const result = await generateInningsSummary({ matchId });
  if (!result) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  res.status(200).json(result);
});
