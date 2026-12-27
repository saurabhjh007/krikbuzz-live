import { useEffect, useRef, useState } from 'react';
import { buildWsUrl } from '../utils/formatters';

/**
 * Native WebSocket hook connecting to /ws?matchId=<id>&since=<seq>.
 * Tracks last processed sequence number and reconnects with exponential backoff
 * to recover every missed delivery without duplicates.
 */
export function useWebSocket({
  matchId,
  initialSince = 0,
  enabled = true,
  onBall,
  onChat,
  onLeaderboard,
  onCommentary,
  onWinProbability,
  onReconnect,
}) {
  const [status, setStatus] = useState('disconnected'); // connecting | connected | reconnecting | disconnected
  const lastSeqRef = useRef(Math.max(0, initialSince));
  const seenSeqRef = useRef(new Set());
  const callbacksRef = useRef({
    onBall,
    onChat,
    onLeaderboard,
    onCommentary,
    onWinProbability,
    onReconnect,
  });

  useEffect(() => {
    callbacksRef.current = {
      onBall,
      onChat,
      onLeaderboard,
      onCommentary,
      onWinProbability,
      onReconnect,
    };
  }, [onBall, onChat, onLeaderboard, onCommentary, onWinProbability, onReconnect]);

  useEffect(() => {
    if (initialSince > lastSeqRef.current) {
      lastSeqRef.current = initialSince;
    }
  }, [initialSince]);

  useEffect(() => {
    if (!enabled || !matchId) {
      return undefined;
    }

    let socket = null;
    let reconnectTimer = null;
    let unmounted = false;
    let attempt = 0;

    const connect = () => {
      if (unmounted) return;
      queueMicrotask(() => {
        if (!unmounted) {
          setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
        }
      });

      const wsUrl = buildWsUrl(matchId, lastSeqRef.current);
      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        if (unmounted) {
          socket.close();
          return;
        }
        const wasReconnect = attempt > 0;
        attempt = 0;
        setStatus('connected');
        if (wasReconnect) {
          callbacksRef.current.onReconnect?.();
        }
      };

      socket.onmessage = (event) => {
        let payload;
        try {
          payload = JSON.parse(event.data);
        } catch {
          return;
        }

        if (payload?.type === 'ball' && payload.ball) {
          const seq = Number(payload.seq ?? payload.ball.seq);
          if (Number.isInteger(seq)) {
            if (seenSeqRef.current.has(seq) || seq <= lastSeqRef.current) {
              return;
            }
            seenSeqRef.current.add(seq);
            lastSeqRef.current = seq;
            // Bound memory usage of dedup set
            if (seenSeqRef.current.size > 600) {
              const first = seenSeqRef.current.values().next().value;
              seenSeqRef.current.delete(first);
            }
          }
          callbacksRef.current.onBall?.(payload.ball);
        } else if (payload?.type === 'chat' && payload.message) {
          callbacksRef.current.onChat?.(payload.message);
        } else if (payload?.type === 'leaderboard' && Array.isArray(payload.leaderboard)) {
          callbacksRef.current.onLeaderboard?.(payload);
        } else if (payload?.type === 'commentary' && payload.seq) {
          callbacksRef.current.onCommentary?.(payload);
        } else if (payload?.type === 'win_probability' && payload.data) {
          callbacksRef.current.onWinProbability?.(payload.data);
        }
      };

      socket.onerror = () => {
        // Error is followed by close, which triggers backoff reconnect
      };

      socket.onclose = () => {
        if (unmounted) return;
        attempt += 1;
        setStatus('reconnecting');
        const delayMs = Math.min(1000 * 2 ** Math.min(attempt - 1, 4), 10000);
        reconnectTimer = setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      unmounted = true;
      clearTimeout(reconnectTimer);
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
        socket.close();
      }
    };
  }, [matchId, enabled]);

  return {
    wsStatus: enabled && matchId ? status : 'disconnected',
    lastSeqRef,
  };
}
