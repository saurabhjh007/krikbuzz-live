import { Ball } from '../models/Ball.js';
import { getAIClient } from './aiClient.js';

export function buildFallbackCommentary(ball, matchSnapshot) {
  const scoreText = matchSnapshot
    ? ` (${matchSnapshot.battingTeam} ${matchSnapshot.runs}/${matchSnapshot.wickets} in ${matchSnapshot.overs})`
    : '';

  if (ball.isWicket) {
    return `WICKET! ${ball.batter} departs (${ball.dismissalType || 'out'}) off ${ball.bowler}!${scoreText}`;
  }
  if (ball.extraType === 'wide') {
    return `Wide ball from ${ball.bowler} — ${ball.extras} extra run(s) added.${scoreText}`;
  }
  if (ball.extraType === 'no-ball') {
    return ball.batRuns > 0
      ? `No-ball! ${ball.batter} cashes in with ${ball.batRuns} off the bat (${ball.runs} total).${scoreText}`
      : `No-ball from ${ball.bowler}, overstepping the line.${scoreText}`;
  }
  if (ball.batRuns === 6) {
    return `SIX! ${ball.batter} dispatches ${ball.bowler} high over the ropes!${scoreText}`;
  }
  if (ball.batRuns === 4) {
    return `FOUR! ${ball.batter} finds the fence cleanly off ${ball.bowler}!${scoreText}`;
  }
  return ball.commentary || `${ball.batter} takes ${ball.runs} run(s) off ${ball.bowler}.${scoreText}`;
}

/**
 * Generates contextual ball commentary strictly after persistence and broadcast.
 * Never delays live delivery fanout; falls back cleanly if Gemini is unavailable or fails.
 */
export async function generateBallCommentary({ ball, matchSnapshot, aiClient = getAIClient() }) {
  const verifiedContext = {
    overBall: `${ball.over}.${ball.ball}`,
    innings: ball.innings,
    batter: ball.batter,
    bowler: ball.bowler,
    batRuns: ball.batRuns,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRunsOnBall: ball.runs,
    isWicket: ball.isWicket,
    dismissalType: ball.dismissalType,
    result: ball.result,
    teamScore: matchSnapshot
      ? `${matchSnapshot.battingTeam} ${matchSnapshot.runs}/${matchSnapshot.wickets} (${matchSnapshot.overs} ov, RR ${matchSnapshot.runRate})`
      : null,
  };

  if (aiClient?.isAvailable()) {
    try {
      const commentary = await aiClient.generateText({
        systemInstruction:
          'You are a concise, energetic cricket TV commentator. Write exactly one crisp sentence (max 24 words) describing ONLY the verified delivery event provided. Never invent shots, fielding positions not implied, statistics, or future events.',
        prompt: `Verified delivery JSON:\n${JSON.stringify(verifiedContext)}`,
        temperature: 0.4,
        maxOutputTokens: 80,
        timeoutMs: 3500,
      });

      await Ball.updateOne(
        { matchId: ball.matchId, seq: ball.seq },
        { $set: { commentary } }
      );

      return { commentary, source: 'gemini' };
    } catch (error) {
      console.warn('[ai-commentary] Gemini unavailable, using fallback:', error.message);
    }
  }

  return {
    commentary: buildFallbackCommentary(ball, matchSnapshot),
    source: 'fallback',
  };
}
