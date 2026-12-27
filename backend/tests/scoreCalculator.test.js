import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  calculateInningsScore,
  calculateMatchScore,
  calculateRequiredRunRate,
  calculateRunRate,
  formatDeliveryResult,
  formatOvers,
  getNextOverAndBall,
  isDeliveryLegal,
  normalizeDelivery,
} from '../src/utils/scoreCalculator.js';

describe('Cricket Score Calculator (Unit)', () => {
  it('formats overs in cricket notation from integer legal balls', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(1), '0.1');
    assert.equal(formatOvers(5), '0.5');
    assert.equal(formatOvers(6), '1.0');
    assert.equal(formatOvers(27), '4.3');
    assert.equal(formatOvers(120), '20.0');
  });

  it('calculates run rate using legal balls, not decimal overs', () => {
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(36, 36), 6);
    // 25 runs in 2.3 overs (15 legal balls) = 10.00 (NOT 25 / 2.3 = 10.87)
    assert.equal(calculateRunRate(25, 15), 10);
    // 10 runs in 1.1 overs (7 legal balls) = 8.57
    assert.equal(calculateRunRate(10, 7), 8.57);
    assert.equal(calculateRunRate(19, 12), 9.5);
  });

  it('calculates required run rate accurately', () => {
    assert.equal(calculateRequiredRunRate(null, 10, 6, 20), null);
    assert.equal(calculateRequiredRunRate(121, 121, 100, 20), 0);
    // Need 60 runs in 30 legal balls (5.0 overs) -> 12.00
    assert.equal(calculateRequiredRunRate(160, 100, 90, 20), 12);
    // Need 1 run with 0 balls left -> null
    assert.equal(calculateRequiredRunRate(160, 159, 120, 20), null);
  });

  it('classifies legal versus illegal deliveries accurately', () => {
    assert.equal(isDeliveryLegal(null), true);
    assert.equal(isDeliveryLegal('bye'), true);
    assert.equal(isDeliveryLegal('leg-bye'), true);
    assert.equal(isDeliveryLegal('penalty'), true);
    assert.equal(isDeliveryLegal('wide'), false);
    assert.equal(isDeliveryLegal('no-ball'), false);
  });

  it('computes over/ball transitions correctly', () => {
    assert.deepEqual(getNextOverAndBall(0), { over: 0, ball: 1 });
    assert.deepEqual(getNextOverAndBall(5), { over: 0, ball: 6 });
    assert.deepEqual(getNextOverAndBall(6), { over: 1, ball: 1 });
    assert.deepEqual(getNextOverAndBall(26), { over: 4, ball: 3 });
  });

  it('normalizes deliveries and rejects invalid dismissal/extra combinations', () => {
    const wide = normalizeDelivery({ extraType: 'wide', extras: 1, batRuns: 0 });
    assert.equal(wide.isLegalDelivery, false);
    assert.equal(wide.runs, 1);
    assert.equal(wide.result, 'WD');

    const nbSix = normalizeDelivery({ extraType: 'no-ball', extras: 1, batRuns: 6 });
    assert.equal(nbSix.isLegalDelivery, false);
    assert.equal(nbSix.runs, 7);
    assert.equal(nbSix.result, 'NB+6');

    assert.throws(() =>
      normalizeDelivery({ extraType: 'wide', extras: 1, batRuns: 0, isWicket: true, dismissalType: 'bowled' })
    );
    assert.throws(() =>
      normalizeDelivery({ extraType: 'no-ball', extras: 1, batRuns: 0, isWicket: true, dismissalType: 'caught' })
    );
    assert.throws(() =>
      normalizeDelivery({ extraType: 'wide', extras: 1, batRuns: 2 })
    );
  });

  it('aggregates normal balls, extras, wickets, batter & bowler stats accurately', () => {
    const deliveries = [
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 4, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true },
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 0, extras: 1, extraType: 'wide', isWicket: false, isLegalDelivery: false },
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 2, extras: 1, extraType: 'no-ball', isWicket: false, isLegalDelivery: false },
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 0, extras: 2, extraType: 'bye', isWicket: false, isLegalDelivery: true },
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 0, extras: 1, extraType: 'leg-bye', isWicket: false, isLegalDelivery: true },
      { innings: 1, batter: 'A', bowler: 'X', batRuns: 0, extras: 0, extraType: null, isWicket: true, dismissalType: 'bowled', isLegalDelivery: true },
      { innings: 1, batter: 'B', bowler: 'X', batRuns: 6, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true },
      { innings: 1, batter: 'B', bowler: 'X', batRuns: 0, extras: 0, extraType: null, isWicket: true, dismissalType: 'run-out', playerOut: 'B', isLegalDelivery: true },
    ];

    const score = calculateInningsScore(deliveries, {
      innings: 1,
      battingTeam: 'Team A',
      bowlingTeam: 'Team B',
      oversLimit: 20,
    });

    // Total runs: 4 + 1(wd) + (2+1 nb) + 2(b) + 1(lb) + 0 + 6 + 0 = 17
    assert.equal(score.runs, 17);
    assert.equal(score.wickets, 2);
    // Legal balls: 6 (wide and no-ball excluded, bye & leg-bye included) -> 1.0 over
    assert.equal(score.legalBalls, 6);
    assert.equal(score.overs, '1.0');
    assert.equal(score.runRate, 17);
    assert.deepEqual(score.extras, {
      wides: 1,
      noBalls: 1,
      byes: 2,
      legByes: 1,
      penalties: 0,
      total: 5,
    });

    const batterA = score.batters.find((b) => b.name === 'A');
    assert.equal(batterA.runs, 6); // 4 + 2 off no-ball
    assert.equal(batterA.balls, 5); // wide excluded, no-ball included
    assert.equal(batterA.fours, 1);
    assert.equal(batterA.isOut, true);

    const bowlerX = score.bowlers.find((b) => b.name === 'X');
    assert.equal(bowlerX.legalBalls, 6);
    assert.equal(bowlerX.overs, '1.0');
    // Bowler charged: 4 + 1(wd) + 3(nb+2) + 6 = 14 (byes & leg-byes excluded)
    assert.equal(bowlerX.runsConceded, 14);
    // Only bowled counts for bowler; run-out does not
    assert.equal(bowlerX.wickets, 1);
    assert.equal(bowlerX.wides, 1);
    assert.equal(bowlerX.noBalls, 1);
  });

  it('keeps innings scores independent and determines match result on chase', () => {
    const balls = [
      // Innings 1 (1 over limit): 10 runs in 6 legal balls
      ...Array.from({ length: 5 }, () => ({
        innings: 1, batter: 'A1', bowler: 'B1', batRuns: 2, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true,
      })),
      { innings: 1, batter: 'A1', bowler: 'B1', batRuns: 0, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true },
      // Innings 2: chases 11 with two sixes in 2 legal balls
      { innings: 2, batter: 'B2', bowler: 'A2', batRuns: 6, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true },
      { innings: 2, batter: 'B2', bowler: 'A2', batRuns: 6, extras: 0, extraType: null, isWicket: false, isLegalDelivery: true },
    ];

    const matchScore = calculateMatchScore(balls, {
      teamAName: 'Alpha',
      teamBName: 'Beta',
      oversLimit: 1,
    });

    assert.equal(matchScore.status, 'COMPLETED');
    assert.equal(matchScore.target, 11);
    assert.equal(matchScore.currentInnings, 2);
    assert.equal(matchScore.inningsScores[0].runs, 10);
    assert.equal(matchScore.inningsScores[0].overs, '1.0');
    assert.equal(matchScore.inningsScores[1].runs, 12);
    assert.equal(matchScore.inningsScores[1].overs, '0.2');
    assert.equal(matchScore.result, 'Beta won by 10 wickets');
    assert.equal(formatDeliveryResult({ batRuns: 4, extraType: null, extras: 0 }), '4');
  });
});
