import { Prediction } from '../models/Prediction.js';

/**
 * Returns ranked leaderboard entries for a match aggregated from SCORED predictions.
 */
export async function getLeaderboard(matchId) {
  const normalizedId = matchId.trim().toLowerCase();

  const rows = await Prediction.aggregate([
    {
      $match: {
        matchId: normalizedId,
        status: 'SCORED',
      },
    },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        totalPoints: { $sum: { $ifNull: ['$points', 0] } },
        totalPredictions: { $sum: 1 },
        correctPredictions: {
          $sum: { $cond: ['$isExact', 1, 0] },
        },
      },
    },
    {
      $sort: {
        totalPoints: -1,
        correctPredictions: -1,
        name: 1,
      },
    },
  ]);

  return rows.map((row, index) => ({
    rank: index + 1,
    userId: row._id.toString(),
    name: row.name,
    totalPoints: row.totalPoints,
    totalPredictions: row.totalPredictions,
    correctPredictions: row.correctPredictions,
    accuracy:
      row.totalPredictions === 0
        ? 0
        : Math.round((row.correctPredictions / row.totalPredictions) * 100),
  }));
}
