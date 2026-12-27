export const MAX_WICKETS = 10;
export const BALLS_PER_OVER = 6;

const ILLEGAL_EXTRA_TYPES = new Set(['wide', 'no-ball']);
const VALID_EXTRA_TYPES = new Set([null, 'wide', 'no-ball', 'bye', 'leg-bye', 'penalty']);
const NON_BOWLER_DISMISSALS = new Set(['run-out']);

export const createEmptyExtras = () => ({
  wides: 0,
  noBalls: 0,
  byes: 0,
  legByes: 0,
  penalties: 0,
  total: 0,
});

/**
 * Formats integer legal balls into cricket overs notation (e.g. 27 -> "4.3").
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Math.trunc(legalBalls || 0));
  const completedOvers = Math.floor(safeBalls / BALLS_PER_OVER);
  const ballsInOver = safeBalls % BALLS_PER_OVER;
  return `${completedOvers}.${ballsInOver}`;
}

/**
 * Calculates run rate using integer legal balls (never decimal overs),
 * avoiding floating-point arithmetic drift before rounding to 2 decimal places.
 */
export function calculateRunRate(runs, legalBalls) {
  const safeRuns = Math.max(0, Math.trunc(runs || 0));
  const safeBalls = Math.max(0, Math.trunc(legalBalls || 0));
  if (safeBalls === 0) {
    return 0;
  }
  return Math.round((safeRuns * BALLS_PER_OVER * 100) / safeBalls) / 100;
}

/**
 * Calculates required run rate for a chase using integer runs and balls remaining.
 */
export function calculateRequiredRunRate(target, currentRuns, legalBalls, oversLimit) {
  if (!Number.isInteger(target) || target <= 0) {
    return null;
  }
  const runsNeeded = Math.max(0, target - Math.trunc(currentRuns || 0));
  if (runsNeeded === 0) {
    return 0;
  }
  const maxLegalBalls = Math.max(0, Math.trunc(oversLimit || 0) * BALLS_PER_OVER);
  const ballsRemaining = Math.max(0, maxLegalBalls - Math.trunc(legalBalls || 0));
  if (ballsRemaining === 0) {
    return null;
  }
  return Math.round((runsNeeded * BALLS_PER_OVER * 100) / ballsRemaining) / 100;
}

/**
 * Determines whether a delivery counts as a legal ball under cricket rules.
 * Wides and no-balls do not count as legal deliveries; byes, leg-byes, and normal balls do.
 */
export function isDeliveryLegal(extraType = null) {
  return !ILLEGAL_EXTRA_TYPES.has(extraType);
}

/**
 * Computes the over index (0-based) and ball number (1..6) for the next delivery
 * given the count of legal balls bowled so far in the innings.
 */
export function getNextOverAndBall(legalBallsBowled) {
  const safeBalls = Math.max(0, Math.trunc(legalBallsBowled || 0));
  return {
    over: Math.floor(safeBalls / BALLS_PER_OVER),
    ball: (safeBalls % BALLS_PER_OVER) + 1,
  };
}

/**
 * Formats a short scoreboard result label for a delivery (e.g. "4", "6", "W", "WD", "NB+4", "1LB").
 */
export function formatDeliveryResult({ batRuns = 0, extras = 0, extraType = null, isWicket = false }) {
  if (isWicket) {
    if (extraType === 'wide') return extras > 1 ? `W+WD+${extras - 1}` : 'W+WD';
    if (extraType === 'no-ball') return batRuns > 0 ? `W+NB+${batRuns}` : 'W+NB';
    return 'W';
  }
  if (extraType === 'wide') return extras > 1 ? `WD+${extras - 1}` : 'WD';
  if (extraType === 'no-ball') {
    const offBat = batRuns > 0 ? `+${batRuns}` : '';
    return `NB${offBat}`;
  }
  if (extraType === 'bye') return `${extras}B`;
  if (extraType === 'leg-bye') return `${extras}LB`;
  if (extraType === 'penalty') return `${extras}P`;
  return String(batRuns);
}

/**
 * Validates and normalizes a raw delivery event into a canonical cricket delivery payload.
 */
export function normalizeDelivery(input) {
  const extraType = input.extraType ?? null;
  if (!VALID_EXTRA_TYPES.has(extraType)) {
    throw new Error(`Invalid extraType: ${String(extraType)}`);
  }

  const batRuns = Math.trunc(input.batRuns ?? 0);
  const extras = Math.trunc(input.extras ?? 0);

  if (batRuns < 0 || batRuns > 6) {
    throw new Error('batRuns must be an integer between 0 and 6');
  }
  if (extras < 0) {
    throw new Error('extras must be a non-negative integer');
  }
  if ((extraType === 'wide' || extraType === 'bye' || extraType === 'leg-bye') && batRuns !== 0) {
    throw new Error(`batRuns must be 0 when extraType is ${extraType}`);
  }
  if (extraType !== null && extras < 1) {
    throw new Error(`extras must be at least 1 when extraType is ${extraType}`);
  }
  if (extraType === null && extras !== 0) {
    throw new Error('extras must be 0 when extraType is null');
  }

  const isWicket = Boolean(input.isWicket);
  const dismissalType = isWicket ? input.dismissalType || null : null;
  if (isWicket && !dismissalType) {
    throw new Error('dismissalType is required when isWicket is true');
  }
  if (isWicket && extraType === 'wide' && !['stumped', 'run-out', 'hit-wicket'].includes(dismissalType)) {
    throw new Error(`Dismissal type ${dismissalType} is not valid off a wide`);
  }
  if (isWicket && extraType === 'no-ball' && dismissalType !== 'run-out') {
    throw new Error(`Dismissal type ${dismissalType} is not valid off a no-ball`);
  }

  const isLegalDelivery = isDeliveryLegal(extraType);
  const runs = batRuns + extras;
  const result = input.result || formatDeliveryResult({ batRuns, extras, extraType, isWicket });

  return {
    ...input,
    extraType,
    batRuns,
    extras,
    runs,
    isWicket,
    dismissalType,
    isLegalDelivery,
    result,
  };
}

/**
 * Calculates independent score totals and player stats for a single innings from its deliveries.
 */
export function calculateInningsScore(deliveries, { innings, battingTeam, bowlingTeam, oversLimit = 20 }) {
  const extras = createEmptyExtras();
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;

  const battersMap = new Map();
  const bowlersMap = new Map();

  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isOut: false,
        dismissalType: null,
      });
    }
    return battersMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        economy: 0,
      });
    }
    return bowlersMap.get(name);
  };

  for (const ball of deliveries) {
    if (ball.innings !== innings) {
      continue;
    }

    const batRuns = Math.trunc(ball.batRuns || 0);
    const ballExtras = Math.trunc(ball.extras || 0);
    const totalBallRuns = batRuns + ballExtras;
    const legal = ball.isLegalDelivery ?? isDeliveryLegal(ball.extraType ?? null);

    runs += totalBallRuns;

    if (ball.extraType === 'wide') {
      extras.wides += ballExtras;
      extras.total += ballExtras;
    } else if (ball.extraType === 'no-ball') {
      extras.noBalls += ballExtras;
      extras.total += ballExtras;
    } else if (ball.extraType === 'bye') {
      extras.byes += ballExtras;
      extras.total += ballExtras;
    } else if (ball.extraType === 'leg-bye') {
      extras.legByes += ballExtras;
      extras.total += ballExtras;
    } else if (ball.extraType === 'penalty') {
      extras.penalties += ballExtras;
      extras.total += ballExtras;
    }

    if (legal) {
      legalBalls += 1;
    }

    if (ball.isWicket) {
      wickets = Math.min(MAX_WICKETS, wickets + 1);
    }

    if (ball.batter) {
      const batter = ensureBatter(ball.batter);
      batter.runs += batRuns;
      // Wides do not count as balls faced by the batter; legal balls and no-balls do
      if (ball.extraType !== 'wide') {
        batter.balls += 1;
      }
      if (batRuns === 4) {
        batter.fours += 1;
      } else if (batRuns === 6) {
        batter.sixes += 1;
      }
      if (ball.isWicket && (!ball.playerOut || ball.playerOut === ball.batter)) {
        batter.isOut = true;
        batter.dismissalType = ball.dismissalType || null;
      }
    }

    if (ball.isWicket && ball.playerOut && ball.playerOut !== ball.batter) {
      const outBatter = ensureBatter(ball.playerOut);
      outBatter.isOut = true;
      outBatter.dismissalType = ball.dismissalType || null;
    }

    if (ball.bowler) {
      const bowler = ensureBowler(ball.bowler);
      if (legal) {
        bowler.legalBalls += 1;
      }
      // Byes, leg-byes, and penalty runs are not charged to the bowler
      const bowlerRuns =
        batRuns + (ball.extraType === 'wide' || ball.extraType === 'no-ball' ? ballExtras : 0);
      bowler.runsConceded += bowlerRuns;
      if (ball.extraType === 'wide') {
        bowler.wides += 1;
      } else if (ball.extraType === 'no-ball') {
        bowler.noBalls += 1;
      }
      if (ball.isWicket && !NON_BOWLER_DISMISSALS.has(ball.dismissalType)) {
        bowler.wickets += 1;
      }
    }
  }

  const batters = Array.from(battersMap.values()).map((batter) => ({
    ...batter,
    strikeRate:
      batter.balls === 0 ? 0 : Math.round((batter.runs * 10000) / batter.balls) / 100,
  }));

  const bowlers = Array.from(bowlersMap.values()).map((bowler) => ({
    ...bowler,
    overs: formatOvers(bowler.legalBalls),
    economy: calculateRunRate(bowler.runsConceded, bowler.legalBalls),
  }));

  const maxLegalBalls = Math.max(0, Math.trunc(oversLimit || 20) * BALLS_PER_OVER);
  const isComplete = wickets >= MAX_WICKETS || legalBalls >= maxLegalBalls;

  return {
    innings,
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    isComplete,
    batters,
    bowlers,
  };
}

/**
 * Calculates full independent innings scores and active match summary from all deliveries in a cycle.
 */
export function calculateMatchScore(deliveries, matchMeta) {
  const { teamAName, teamBName, oversLimit = 20 } = matchMeta;

  const innings1 = calculateInningsScore(deliveries, {
    innings: 1,
    battingTeam: teamAName,
    bowlingTeam: teamBName,
    oversLimit,
  });

  const hasInnings2Balls = deliveries.some((ball) => ball.innings === 2);
  const shouldStartInnings2 = innings1.isComplete || hasInnings2Balls;

  const target = innings1.isComplete ? innings1.runs + 1 : null;

  const innings2 = calculateInningsScore(deliveries, {
    innings: 2,
    battingTeam: teamBName,
    bowlingTeam: teamAName,
    oversLimit,
  });

  const targetChased = target !== null && innings2.runs >= target;
  const innings2Done = innings2.isComplete || targetChased;

  let status = 'LIVE';
  let result = null;

  if (shouldStartInnings2 && innings2Done) {
    status = 'COMPLETED';
    if (innings2.runs >= target) {
      const wicketsRemaining = MAX_WICKETS - innings2.wickets;
      const word = wicketsRemaining === 1 ? 'wicket' : 'wickets';
      result = `${teamBName} won by ${wicketsRemaining} ${word}`;
    } else if (innings2.runs === innings1.runs) {
      result = 'Match tied';
    } else {
      const runMargin = innings1.runs - innings2.runs;
      const word = runMargin === 1 ? 'run' : 'runs';
      result = `${teamAName} won by ${runMargin} ${word}`;
    }
  }

  const activeInningsNumber = shouldStartInnings2 ? 2 : 1;
  const activeInnings = activeInningsNumber === 2 ? innings2 : innings1;
  const requiredRunRate =
    activeInningsNumber === 2
      ? calculateRequiredRunRate(target, innings2.runs, innings2.legalBalls, oversLimit)
      : null;

  const inningsScores = shouldStartInnings2
    ? [stripPlayerStats(innings1), stripPlayerStats({ ...innings2, isComplete: innings2Done })]
    : [stripPlayerStats(innings1)];

  return {
    status,
    currentInnings: activeInningsNumber,
    battingTeam: activeInnings.battingTeam,
    bowlingTeam: activeInnings.bowlingTeam,
    runs: activeInnings.runs,
    wickets: activeInnings.wickets,
    legalBalls: activeInnings.legalBalls,
    overs: activeInnings.overs,
    runRate: activeInnings.runRate,
    target,
    requiredRunRate,
    extras: activeInnings.extras,
    result,
    inningsScores,
    inningsDetails: {
      1: innings1,
      2: innings2,
    },
  };
}

const stripPlayerStats = ({ batters, bowlers, ...summary }) => summary;
