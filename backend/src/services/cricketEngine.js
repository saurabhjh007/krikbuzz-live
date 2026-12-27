import { env } from '../config/env.js';
import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import {
  calculateMatchScore,
  getNextOverAndBall,
  normalizeDelivery,
} from '../utils/scoreCalculator.js';

const ballListeners = new Set();
const matchUpdateListeners = new Set();

/**
 * Registers a listener invoked strictly AFTER a delivery is persisted in MongoDB.
 * Returns an unsubscribe function.
 */
export function onBallPersisted(listener) {
  ballListeners.add(listener);
  return () => {
    ballListeners.delete(listener);
  };
}

/**
 * Registers a listener invoked AFTER Match scoreboard totals are updated in MongoDB.
 * Receives `{ match, ball, score }`. Returns an unsubscribe function.
 */
export function onMatchUpdated(listener) {
  matchUpdateListeners.add(listener);
  return () => {
    matchUpdateListeners.delete(listener);
  };
}

const notifyBallPersisted = (ball) => {
  for (const listener of ballListeners) {
    try {
      listener(ball);
    } catch (error) {
      console.error('[engine] Ball listener error:', error.message);
    }
  }
};

const notifyMatchUpdated = (payload) => {
  for (const listener of matchUpdateListeners) {
    try {
      listener(payload);
    } catch (error) {
      console.error('[engine] Match update listener error:', error.message);
    }
  }
};

export const DEFAULT_DEMO_TEAMS = Object.freeze({
  teamA: {
    name: 'India Blue',
    shortName: 'IND',
    players: [
      'Aarav Sharma',
      'Rohan Verma',
      'Vikram Nair',
      'Kabir Patel',
      'Siddharth Rao',
      'Dev Kulkarni',
      'Karan Malhotra',
      'Arjun Iyer',
      'Nikhil Joshi',
      'Pranav Mehta',
      'Ishaan Sen',
    ],
  },
  teamB: {
    name: 'Mumbai Mavericks',
    shortName: 'MAV',
    players: [
      'Harsh Desai',
      'Yash Kapoor',
      'Rishi Menon',
      'Tanmay Gupta',
      'Samarth Bhatt',
      'Varun Khanna',
      'Omkar Kulkarni',
      'Dhruv Tiwari',
      'Anirudh Bose',
      'Mayank Joshi',
      'Kunal Shetty',
    ],
  },
});

const initialSimulationState = (battingTeam, bowlingTeam) => ({
  striker: battingTeam.players[0],
  nonStriker: battingTeam.players[1],
  bowler: bowlingTeam.players[bowlingTeam.players.length - 1],
  strikerIndex: 0,
  nonStrikerIndex: 1,
  nextBatterIndex: 2,
  bowlerIndex: bowlingTeam.players.length - 1,
});

/**
 * Ensures a match document exists (idempotent upsert) and returns the stored Match.
 */
export async function ensureMatch({
  matchId = env.demoMatchId,
  title = 'India Blue vs Mumbai Mavericks — Live T20',
  format = 'T20',
  oversLimit = 20,
  teams = DEFAULT_DEMO_TEAMS,
} = {}) {
  const normalizedId = matchId.trim().toLowerCase();

  const existing = await Match.findOne({ matchId: normalizedId });
  if (existing) {
    return existing;
  }

  try {
    return await Match.create({
      matchId: normalizedId,
      title,
      format,
      oversLimit,
      teams,
      status: 'LIVE',
      cycle: 1,
      currentInnings: 1,
      battingTeam: teams.teamA.name,
      bowlingTeam: teams.teamB.name,
      lastSeq: 0,
      inningsScores: [
        {
          innings: 1,
          battingTeam: teams.teamA.name,
          bowlingTeam: teams.teamB.name,
          runs: 0,
          wickets: 0,
          legalBalls: 0,
          overs: '0.0',
          runRate: 0,
          isComplete: false,
        },
      ],
      simulationState: initialSimulationState(teams.teamA, teams.teamB),
    });
  } catch (error) {
    // Handle concurrent creation race cleanly
    if (error.code === 11000) {
      return Match.findOne({ matchId: normalizedId });
    }
    throw error;
  }
}

/**
 * Atomically allocates the next strictly increasing sequence number for a match in MongoDB.
 * Survives server restarts and guarantees unique sequences under concurrent writes.
 */
export async function allocateNextSeq(matchId) {
  const normalizedId = matchId.trim().toLowerCase();
  const updated = await Match.findOneAndUpdate(
    { matchId: normalizedId },
    { $inc: { lastSeq: 1 } },
    { returnDocument: 'after', projection: { lastSeq: 1 } }
  );

  if (!updated) {
    throw new Error(`Match not found when allocating sequence for matchId=${normalizedId}`);
  }

  return updated.lastSeq;
}

/**
 * Advances striker/non-striker/bowler state deterministically after a recorded delivery.
 */
export function advanceSimulationState({
  currentState,
  battingPlayers,
  bowlingPlayers,
  delivery,
  previousLegalBalls,
  inningsChanged,
  nextBattingPlayers,
  nextBowlingPlayers,
}) {
  if (inningsChanged) {
    return initialSimulationState({ players: nextBattingPlayers }, { players: nextBowlingPlayers });
  }

  let { striker, nonStriker, bowler, strikerIndex, nonStrikerIndex, nextBatterIndex, bowlerIndex } =
    currentState;

  if (delivery.isWicket) {
    const incomingIdx = nextBatterIndex;
    const incomingBatter =
      incomingIdx < battingPlayers.length ? battingPlayers[incomingIdx] : null;
    const outIsNonStriker = delivery.playerOut && delivery.playerOut === nonStriker;

    if (outIsNonStriker) {
      nonStriker = incomingBatter;
      nonStrikerIndex = incomingIdx;
    } else {
      striker = incomingBatter;
      strikerIndex = incomingIdx;
    }
    nextBatterIndex += 1;
  }

  // Rotate strike on odd runs completed (bat runs for normal/no-ball, extras for bye/leg-bye)
  const runningRuns =
    delivery.extraType === 'bye' || delivery.extraType === 'leg-bye'
      ? delivery.extras
      : delivery.extraType === 'wide'
        ? Math.max(0, delivery.extras - 1)
        : delivery.batRuns;

  if (runningRuns % 2 === 1 && striker && nonStriker) {
    [striker, nonStriker] = [nonStriker, striker];
    [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
  }

  // Rotate strike and bowler at end of every completed legal over (6 legal balls)
  const legalBallsAfter = previousLegalBalls + (delivery.isLegalDelivery ? 1 : 0);
  const completedOver = delivery.isLegalDelivery && legalBallsAfter > 0 && legalBallsAfter % 6 === 0;

  if (completedOver) {
    if (striker && nonStriker) {
      [striker, nonStriker] = [nonStriker, striker];
      [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
    }
    // Rotate among the last 5 bowling options
    const minBowlerIdx = Math.max(0, bowlingPlayers.length - 5);
    const poolSize = bowlingPlayers.length - minBowlerIdx;
    const relative = (bowlerIndex - minBowlerIdx + 1) % poolSize;
    bowlerIndex = minBowlerIdx + relative;
    bowler = bowlingPlayers[bowlerIndex];
  }

  return {
    striker,
    nonStriker,
    bowler,
    strikerIndex,
    nonStrikerIndex,
    nextBatterIndex,
    bowlerIndex,
  };
}

/**
 * Resets match scoreboard for a fresh continuous demo cycle WITHOUT resetting lastSeq,
 * so WebSocket cursors and replay queries (`?since=<seq>`) remain strictly monotonic forever.
 */
export async function startNewMatchCycle(matchId) {
  const normalizedId = matchId.trim().toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId });
  if (!match) {
    throw new Error(`Match not found: ${normalizedId}`);
  }

  const nextCycle = (match.cycle || 1) + 1;
  const resetState = initialSimulationState(match.teams.teamA, match.teams.teamB);

  return Match.findOneAndUpdate(
    { matchId: normalizedId },
    {
      $set: {
        cycle: nextCycle,
        status: 'LIVE',
        currentInnings: 1,
        battingTeam: match.teams.teamA.name,
        bowlingTeam: match.teams.teamB.name,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        overs: '0.0',
        runRate: 0,
        target: null,
        requiredRunRate: null,
        extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: 0, total: 0 },
        inningsScores: [
          {
            innings: 1,
            battingTeam: match.teams.teamA.name,
            bowlingTeam: match.teams.teamB.name,
            runs: 0,
            wickets: 0,
            legalBalls: 0,
            overs: '0.0',
            runRate: 0,
            isComplete: false,
          },
        ],
        result: null,
        simulationState: resetState,
      },
    },
    { returnDocument: 'after' }
  );
}

/**
 * Persists a delivery with an atomically allocated sequence number BEFORE recalculating
 * and updating the Match scoreboard from persisted Ball documents.
 */
export async function recordDelivery(matchId, deliveryInput) {
  const normalizedId = matchId.trim().toLowerCase();
  const match = await Match.findOne({ matchId: normalizedId });
  if (!match) {
    throw new Error(`Match not found: ${normalizedId}`);
  }

  const cycle = match.cycle || 1;
  const previousBalls = await Ball.find({ matchId: normalizedId, cycle })
    .sort({ seq: 1 })
    .lean();

  const previousScore = calculateMatchScore(previousBalls, {
    teamAName: match.teams.teamA.name,
    teamBName: match.teams.teamB.name,
    oversLimit: match.oversLimit,
  });

  if (previousScore.status === 'COMPLETED') {
    throw new Error(`Match ${normalizedId} is already completed`);
  }

  const innings = deliveryInput.innings ?? previousScore.currentInnings;
  const inningsObj = previousScore.inningsDetails[innings];
  const previousLegalBalls = inningsObj.legalBalls;
  const { over, ball } = getNextOverAndBall(previousLegalBalls);

  const normalized = normalizeDelivery({
    ...deliveryInput,
    matchId: normalizedId,
    cycle,
    innings,
    over,
    ball,
  });

  // Allocate strictly increasing persistent sequence number atomically in MongoDB
  const seq = await allocateNextSeq(normalizedId);

  // Persist the delivery BEFORE updating the scoreboard
  const savedBallDoc = await Ball.create({
    matchId: normalizedId,
    cycle,
    seq,
    innings: normalized.innings,
    over: normalized.over,
    ball: normalized.ball,
    batter: normalized.batter,
    bowler: normalized.bowler,
    batRuns: normalized.batRuns,
    extras: normalized.extras,
    extraType: normalized.extraType,
    runs: normalized.runs,
    isWicket: normalized.isWicket,
    dismissalType: normalized.dismissalType,
    playerOut: normalized.playerOut || (normalized.isWicket ? normalized.batter : null),
    isLegalDelivery: normalized.isLegalDelivery,
    result: normalized.result,
    commentary: normalized.commentary,
  });

  const savedBall = savedBallDoc.toObject();
  // Broadcast immediately after persistence so live WebSocket fanout never waits on non-critical work
  notifyBallPersisted(savedBall);

  const allCycleBalls = await Ball.find({ matchId: normalizedId, cycle })
    .sort({ seq: 1 })
    .lean();

  const nextScore = calculateMatchScore(allCycleBalls, {
    teamAName: match.teams.teamA.name,
    teamBName: match.teams.teamB.name,
    oversLimit: match.oversLimit,
  });

  const battingPlayers =
    innings === 1 ? match.teams.teamA.players : match.teams.teamB.players;
  const bowlingPlayers =
    innings === 1 ? match.teams.teamB.players : match.teams.teamA.players;
  const inningsChanged = nextScore.currentInnings !== innings;

  const nextSimState = advanceSimulationState({
    currentState: match.simulationState?.toObject
      ? match.simulationState.toObject()
      : match.simulationState || initialSimulationState(match.teams.teamA, match.teams.teamB),
    battingPlayers,
    bowlingPlayers,
    delivery: savedBall,
    previousLegalBalls,
    inningsChanged,
    nextBattingPlayers: match.teams.teamB.players,
    nextBowlingPlayers: match.teams.teamA.players,
  });

  const updatedMatch = await Match.findOneAndUpdate(
    { matchId: normalizedId },
    {
      $set: {
        status: nextScore.status,
        currentInnings: nextScore.currentInnings,
        battingTeam: nextScore.battingTeam,
        bowlingTeam: nextScore.bowlingTeam,
        runs: nextScore.runs,
        wickets: nextScore.wickets,
        legalBalls: nextScore.legalBalls,
        overs: nextScore.overs,
        runRate: nextScore.runRate,
        target: nextScore.target,
        requiredRunRate: nextScore.requiredRunRate,
        extras: nextScore.extras,
        inningsScores: nextScore.inningsScores,
        result: nextScore.result,
        simulationState: nextSimState,
      },
    },
    { returnDocument: 'after' }
  );

  notifyMatchUpdated({ match: updatedMatch, ball: savedBall, score: nextScore });

  return { match: updatedMatch, ball: savedBall, score: nextScore };
}

/**
 * Returns persisted deliveries strictly after `sinceSeq` in ascending sequence order.
 */
export async function getBallsSince(matchId, sinceSeq = 0) {
  const normalizedId = matchId.trim().toLowerCase();
  return Ball.find({
    matchId: normalizedId,
    seq: { $gt: sinceSeq },
  })
    .sort({ seq: 1 })
    .lean();
}
