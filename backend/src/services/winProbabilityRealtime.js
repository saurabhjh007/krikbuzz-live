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

/**
 * Subscribes to match state updates and recalculates + broadcasts win probability
 * asynchronously without ever delaying ball persistence or ball WebSocket fanout.
 * Guards against stale updates using monotonic `(cycle, seq)` ordering.
 */
export function attachWinProbabilityHandlers({
  connectionManager = defaultConnectionManager,
  aiClientProvider = getAIClient,
  simulationCount,
} = {}) {
  const latestSeenByMatch = new Map();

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

        connectionManager.broadcastEvent(matchId, {
          type: 'win_probability',
          data: prediction,
        });

        const aiClient = aiClientProvider();
        if (!aiClient?.isAvailable()) {
          return;
        }

        // Fire-and-forget async AI explanation; never changes percentages or blocks updates
        void generateWinProbabilityExplanation({
          prediction,
          previousPrediction,
          lastBall: ball,
          aiClient,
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
