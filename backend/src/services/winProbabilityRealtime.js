import { WinProbabilitySnapshot } from '../models/WinProbabilitySnapshot.js';
import { connectionManager as defaultConnectionManager } from '../websocket/connectionManager.js';
import { getAIClient } from './aiClient.js';
import { onMatchUpdated } from './cricketEngine.js';
import { generateWinProbabilityExplanation } from './matchQAService.js';
import {
  calculateAndStoreMatchWinProbability,
  getCachedWinProbability,
  updateCachedWinProbability,
} from './winProbabilityService.js';

const EXPLANATION_SWING_THRESHOLD = 5.0;
const EXPLANATION_MIN_BALL_INTERVAL = 6;
const EXPLANATION_MIN_TIME_INTERVAL_MS = 20_000;

/**
 * Selective Gemini trigger for win-probability explanations so numeric probabilities
 * update every ball without exhausting Free Tier RPM limits.
 */
export function shouldExplainWinProbability({
  prediction,
  previousPrediction = null,
  lastBall = null,
  lastExplained = null,
  now = Date.now(),
}) {
  if (!prediction?.available) return false;
  if (!previousPrediction || !previousPrediction.available) return true;
  if (prediction.cycle !== previousPrediction.cycle) return true;
  if (prediction.status === 'DECIDED' || prediction.status === 'TIE') return true;
  if (lastBall?.isWicket) return true;
  if (lastBall?.batRuns === 4 || lastBall?.batRuns === 6) return true;

  const swing = Math.abs(
    prediction.battingTeamProbability - previousPrediction.battingTeamProbability
  );
  if (swing >= EXPLANATION_SWING_THRESHOLD) return true;

  if (!lastExplained || lastExplained.cycle !== prediction.cycle) return true;

  const ballDelta = prediction.seq - lastExplained.seq;
  const elapsedMs = now - lastExplained.timestamp;
  return ballDelta >= EXPLANATION_MIN_BALL_INTERVAL && elapsedMs >= EXPLANATION_MIN_TIME_INTERVAL_MS;
}

/**
 * Subscribes to match state updates and recalculates + broadcasts win probability
 * asynchronously without ever delaying ball persistence or ball WebSocket fanout.
 * Guards against stale updates using monotonic `(cycle, seq)` ordering.
 */
export function attachWinProbabilityHandlers({
  connectionManager = defaultConnectionManager,
  aiClientProvider = getAIClient,
  rateLimiter = null,
  simulationCount,
  nowFn = () => Date.now(),
} = {}) {
  const latestSeenByMatch = new Map();
  const lastAiExplainedByMatch = new Map();

  const isStale = (matchId, cycle, seq) => {
    const latest = latestSeenByMatch.get(matchId);
    if (!latest) return false;
    return cycle < latest.cycle || (cycle === latest.cycle && seq < latest.seq);
  };

  return onMatchUpdated(({ match, ball }) => {
    if (!match) return;

    const matchId = match.matchId;
    const cycle = match.cycle || 1;
    const seq = match.lastSeq || 0;

    if (isStale(matchId, cycle, seq)) {
      return;
    }

    const previousPrediction = getCachedWinProbability(matchId);
    latestSeenByMatch.set(matchId, { cycle, seq });

    void calculateAndStoreMatchWinProbability(match, {
      yieldEveryChunk: true,
      ...(simulationCount ? { simulationCount } : {}),
    })
      .then((prediction) => {
        if (isStale(matchId, cycle, seq)) {
          return;
        }

        // Always broadcast numeric probabilities immediately, independently of Gemini
        connectionManager.broadcastEvent(matchId, {
          type: 'win_probability',
          data: prediction,
        });

        const aiClient = aiClientProvider();
        if (!aiClient?.isAvailable()) {
          return;
        }

        const lastExplained = lastAiExplainedByMatch.get(matchId) || null;
        if (
          !shouldExplainWinProbability({
            prediction,
            previousPrediction,
            lastBall: ball,
            lastExplained,
            now: nowFn(),
          })
        ) {
          return;
        }

        // Mark checkpoint immediately so concurrent/adjacent balls respect the controlled interval
        lastAiExplainedByMatch.set(matchId, { cycle, seq, timestamp: nowFn() });

        // Fire-and-forget async AI explanation; never changes percentages or blocks updates
        void generateWinProbabilityExplanation({
          prediction,
          previousPrediction,
          lastBall: ball,
          aiClient,
          rateLimiter,
        })
          .then(async ({ explanation, source }) => {
            if (source !== 'gemini' || isStale(matchId, cycle, seq)) {
              return;
            }

            const updatedPrediction = {
              ...prediction,
              explanation,
              explanationSource: 'gemini',
            };

            await WinProbabilitySnapshot.updateOne(
              { matchId, cycle, seq },
              { $set: { explanation, explanationSource: 'gemini' } }
            );

            // Re-check staleness after async DB write before updating cache & broadcasting
            if (!isStale(matchId, cycle, seq)) {
              updateCachedWinProbability(matchId, updatedPrediction);
              connectionManager.broadcastEvent(matchId, {
                type: 'win_probability',
                data: updatedPrediction,
              });
            }
          })
          .catch((error) => {
            console.warn('[win-prob-ai] Async explanation skipped:', error.message);
          });
      })
      .catch((error) => {
        console.error('[win-prob] Failed to calculate/broadcast probability:', error.message);
      });
  });
}
