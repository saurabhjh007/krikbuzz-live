import { AppError } from '../middleware/errorMiddleware.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { ALLOWED_BUCKETS, Prediction } from '../models/Prediction.js';

export const POINTS_EXACT = 10;
export const POINTS_ADJACENT = 3;
export const POINTS_MISS = 0;

/**
 * Maps total runs in an over to its prediction bucket.
 */
export function getBucketForRuns(runs) {
  const safeRuns = Math.max(0, Math.trunc(runs || 0));
  if (safeRuns <= 5) return '0-5';
  if (safeRuns <= 10) return '6-10';
  return '11+';
}

/**
 * Awards 10 pts for exact bucket, 3 pts for adjacent bucket, 0 otherwise.
 */
export function scorePredictionBucket(predictedBucket, actualRuns) {
  const actualBucket = getBucketForRuns(actualRuns);
  const predictedIdx = ALLOWED_BUCKETS.indexOf(predictedBucket);
  const actualIdx = ALLOWED_BUCKETS.indexOf(actualBucket);

  if (predictedIdx === -1 || actualIdx === -1) {
    throw new Error(`Invalid prediction bucket: ${String(predictedBucket)}`);
  }

  const diff = Math.abs(predictedIdx - actualIdx);
  if (diff === 0) {
    return { actualBucket, points: POINTS_EXACT, isExact: true };
  }
  if (diff === 1) {
    return { actualBucket, points: POINTS_ADJACENT, isExact: false };
  }
  return { actualBucket, points: POINTS_MISS, isExact: false };
}

/**
 * Checks whether an over has already started (or finished) for a given match cycle.
 * Predictions are strictly locked once any delivery (legal or illegal) for that over exists.
 */
export async function hasOverStarted(match, innings, over) {
  if (match.status === 'COMPLETED') {
    return true;
  }
  if (innings < match.currentInnings) {
    return true;
  }
  if (innings === match.currentInnings) {
    const currentOver = Math.floor((match.legalBalls || 0) / 6);
    if (over < currentOver) {
      return true;
    }
    if (over === currentOver && (match.legalBalls || 0) % 6 > 0) {
      return true;
    }
  }

  const firstBall = await Ball.exists({
    matchId: match.matchId,
    cycle: match.cycle || 1,
    innings,
    over,
  });

  return Boolean(firstBall);
}

/**
 * Submits a single prediction for an upcoming over before it begins.
 * Rejects late submissions and duplicate/changed predictions with HTTP 409.
 */
export async function submitPrediction({ matchId, user, innings, over, bucket }) {
  const normalizedId = matchId.trim().toLowerCase();

  if (innings !== 1 && innings !== 2) {
    throw new AppError('Innings must be 1 or 2.', 400);
  }
  if (!Number.isInteger(over) || over < 0) {
    throw new AppError('Over must be a non-negative integer.', 400);
  }
  if (!ALLOWED_BUCKETS.includes(bucket)) {
    throw new AppError(`Invalid bucket. Allowed values: ${ALLOWED_BUCKETS.join(', ')}.`, 400);
  }

  const match = await Match.findOne({ matchId: normalizedId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${normalizedId}`, 404);
  }
  if (match.status === 'COMPLETED') {
    throw new AppError('Predictions are closed because this match is completed.', 409);
  }
  if (over >= match.oversLimit) {
    throw new AppError(`Over must be less than match overs limit (${match.oversLimit}).`, 400);
  }

  const cycle = match.cycle || 1;
  const started = await hasOverStarted(match, innings, over);
  if (started) {
    throw new AppError(
      `Predictions for innings ${innings}, over ${over} are locked because the over has already started.`,
      409
    );
  }

  const existing = await Prediction.findOne({
    matchId: normalizedId,
    cycle,
    userId: user.id,
    innings,
    over,
  })
    .select('_id status')
    .lean();

  if (existing) {
    throw new AppError(
      'You have already submitted a prediction for this over and it cannot be changed.',
      409
    );
  }

  try {
    const prediction = await Prediction.create({
      matchId: normalizedId,
      cycle,
      userId: user.id,
      userName: user.name,
      innings,
      over,
      bucket,
      status: 'OPEN',
    });
    return prediction.toObject();
  } catch (error) {
    if (error.code === 11000) {
      throw new AppError(
        'You have already submitted a prediction for this over and it cannot be changed.',
        409
      );
    }
    throw error;
  }
}

/**
 * Locks all OPEN predictions for an over as soon as its first delivery is bowled.
 */
export async function lockOverPredictions(matchId, cycle, innings, over) {
  const result = await Prediction.updateMany(
    {
      matchId: matchId.trim().toLowerCase(),
      cycle,
      innings,
      over,
      status: 'OPEN',
    },
    { $set: { status: 'LOCKED' } }
  );
  return result.modifiedCount || 0;
}

/**
 * Calculates actual runs scored in the over from persisted Ball documents and awards points.
 */
export async function scoreOverPredictions(matchId, cycle, innings, over) {
  const normalizedId = matchId.trim().toLowerCase();
  const pending = await Prediction.find({
    matchId: normalizedId,
    cycle,
    innings,
    over,
    status: { $in: ['OPEN', 'LOCKED'] },
  });

  if (pending.length === 0) {
    return { scoredCount: 0, actualRuns: 0, actualBucket: '0-5' };
  }

  const overBalls = await Ball.find({
    matchId: normalizedId,
    cycle,
    innings,
    over,
  })
    .select('runs')
    .lean();

  const actualRuns = overBalls.reduce((sum, b) => sum + (b.runs || 0), 0);
  const actualBucket = getBucketForRuns(actualRuns);

  const ops = pending.map((prediction) => {
    const { points, isExact } = scorePredictionBucket(prediction.bucket, actualRuns);
    return {
      updateOne: {
        filter: { _id: prediction._id },
        update: {
          $set: {
            status: 'SCORED',
            actualRuns,
            points,
            isExact,
          },
        },
      },
    };
  });

  await Prediction.bulkWrite(ops);

  return { scoredCount: pending.length, actualRuns, actualBucket };
}

/**
 * Invoked after every persisted delivery to lock the current over and score it upon completion.
 */
export async function handleBallForPredictions(ball) {
  const cycle = ball.cycle || 1;
  await lockOverPredictions(ball.matchId, cycle, ball.innings, ball.over);

  const overCompleted = ball.isLegalDelivery && ball.ball === 6;
  if (overCompleted) {
    return scoreOverPredictions(ball.matchId, cycle, ball.innings, ball.over);
  }

  // Also score partial over if an innings ends early (all out at 10 wickets)
  if (ball.isWicket) {
    const match = await Match.findOne({ matchId: ball.matchId })
      .select('wickets currentInnings status')
      .lean();
    if (match && (match.wickets >= 10 || match.status === 'COMPLETED')) {
      return scoreOverPredictions(ball.matchId, cycle, ball.innings, ball.over);
    }
  }

  return null;
}

export async function getUserPredictions(matchId, userId) {
  return Prediction.find({
    matchId: matchId.trim().toLowerCase(),
    userId,
  })
    .sort({ cycle: -1, innings: -1, over: -1 })
    .limit(50)
    .lean();
}
