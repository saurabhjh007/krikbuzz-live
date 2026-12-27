import { useCallback, useEffect, useRef, useState } from 'react';
import { getApiErrorMessage } from '../services/api';
import {
  fetchBallsSince,
  fetchChatMessages,
  fetchLeaderboard,
  fetchMatchDetails,
  fetchMatchSummary,
  fetchMyPredictions,
  fetchWinProbability,
} from '../services/matchService';
import { useAuth } from './useAuth';
import { useWebSocket } from './useWebSocket';

export function useMatch(matchId = 'demo') {
  const { isAuthenticated } = useAuth();
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [aiSummary, setAiSummary] = useState(null);
  const [winProbability, setWinProbability] = useState(null);
  const [winProbHistory, setWinProbHistory] = useState([]);
  const [winProbLoading, setWinProbLoading] = useState(true);
  const [winProbUpdating, setWinProbUpdating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [initialSince, setInitialSince] = useState(0);
  const [wsEnabled, setWsEnabled] = useState(false);

  const refreshTimerRef = useRef(null);
  const winProbCycleRef = useRef(null);

  const refreshDetails = useCallback(async () => {
    try {
      const details = await fetchMatchDetails(matchId);
      setMatch(details);
    } catch {
      // Keep existing live state on transient background refresh error
    }
  }, [matchId]);

  const scheduleDetailsRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshDetails();
    }, 250);
  }, [refreshDetails]);

  const refreshPredictions = useCallback(async () => {
    if (!isAuthenticated) {
      setMyPredictions([]);
      return;
    }
    try {
      const preds = await fetchMyPredictions(matchId);
      setMyPredictions(preds);
    } catch {
      // Ignore transient prediction refresh failures
    }
  }, [matchId, isAuthenticated]);

  const refreshLeaderboard = useCallback(async () => {
    try {
      const rows = await fetchLeaderboard(matchId);
      setLeaderboard(rows);
    } catch {
      // Ignore transient leaderboard refresh failures
    }
  }, [matchId]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setWinProbLoading(true);
    setError(null);
    setWsEnabled(false);
    try {
      const [details, allBalls, lb, chat, summary, winProbData] = await Promise.all([
        fetchMatchDetails(matchId),
        fetchBallsSince(matchId, 0),
        fetchLeaderboard(matchId),
        fetchChatMessages(matchId),
        fetchMatchSummary(matchId).catch(() => null),
        fetchWinProbability(matchId).catch(() => null),
      ]);

      setMatch(details);
      const maxSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;
      setBalls([...allBalls].reverse().slice(0, 80));
      setInitialSince(maxSeq);
      setLeaderboard(lb);
      setChatMessages(chat);
      setAiSummary(summary);
      if (winProbData) {
        setWinProbability(winProbData.winProbability || null);
        setWinProbHistory(winProbData.history || []);
        winProbCycleRef.current = winProbData.winProbability?.cycle ?? null;
      }
      setWinProbUpdating(false);
      setWsEnabled(true);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to load live match data.'));
    } finally {
      setLoading(false);
      setWinProbLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [details, allBalls, lb, chat, summary, winProbData] = await Promise.all([
          fetchMatchDetails(matchId),
          fetchBallsSince(matchId, 0),
          fetchLeaderboard(matchId),
          fetchChatMessages(matchId),
          fetchMatchSummary(matchId).catch(() => null),
          fetchWinProbability(matchId).catch(() => null),
        ]);
        if (!active) return;

        setMatch(details);
        const maxSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;
        setBalls([...allBalls].reverse().slice(0, 80));
        setInitialSince(maxSeq);
        setLeaderboard(lb);
        setChatMessages(chat);
        setAiSummary(summary);
        if (winProbData) {
          setWinProbability(winProbData.winProbability || null);
          setWinProbHistory(winProbData.history || []);
          winProbCycleRef.current = winProbData.winProbability?.cycle ?? null;
        }
        setWinProbUpdating(false);
        setError(null);
        setWsEnabled(true);
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err, 'Failed to load live match data.'));
      } finally {
        if (active) {
          setLoading(false);
          setWinProbLoading(false);
        }
      }
    };

    void init();
    return () => {
      active = false;
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    };
  }, [matchId]);

  useEffect(() => {
    let active = true;
    const syncPredictions = async () => {
      if (!isAuthenticated) {
        if (active) setMyPredictions([]);
        return;
      }
      try {
        const preds = await fetchMyPredictions(matchId);
        if (active) setMyPredictions(preds);
      } catch {
        // Ignore transient prediction refresh failures
      }
    };
    void syncPredictions();
    return () => {
      active = false;
    };
  }, [matchId, isAuthenticated]);

  const handleBall = useCallback(
    (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        return [ball, ...prev].slice(0, 80);
      });
      setWinProbUpdating(true);
      scheduleDetailsRefresh();
      if ((ball.isLegalDelivery && ball.ball === 6) || ball.isWicket) {
        void refreshPredictions();
      }
    },
    [scheduleDetailsRefresh, refreshPredictions]
  );

  const handleWinProbability = useCallback((data) => {
    setWinProbLoading(false);
    setWinProbUpdating(false);

    setWinProbability((prev) => {
      if (
        prev &&
        data.cycle === prev.cycle &&
        data.seq < prev.seq
      ) {
        return prev;
      }
      return data;
    });

    const cycleChanged =
      winProbCycleRef.current !== null &&
      data.cycle !== undefined &&
      data.cycle !== winProbCycleRef.current;

    if (data.cycle !== undefined) {
      winProbCycleRef.current = data.cycle;
    }

    if (!data.available) {
      if (cycleChanged) {
        setWinProbHistory([]);
      }
      return;
    }

    const point = {
      seq: data.seq,
      innings: data.innings,
      overs: data.overs,
      score: data.currentScore,
      battingTeam: data.battingTeam,
      bowlingTeam: data.bowlingTeam,
      battingTeamProbability: data.battingTeamProbability,
      bowlingTeamProbability: data.bowlingTeamProbability,
      calculatedAt: data.calculatedAt,
    };

    setWinProbHistory((prev) => {
      const base = cycleChanged ? [] : prev;
      const existingIdx = base.findIndex((p) => p.seq === point.seq);
      if (existingIdx !== -1) {
        const copy = [...base];
        copy[existingIdx] = point;
        return copy;
      }
      return [...base, point].sort((a, b) => a.seq - b.seq);
    });
  }, []);

  const handleReconnect = useCallback(async () => {
    void refreshDetails();
    void refreshLeaderboard();
    void refreshPredictions();
    try {
      const winProbData = await fetchWinProbability(matchId);
      if (winProbData?.winProbability) {
        setWinProbability(winProbData.winProbability);
        setWinProbHistory(winProbData.history || []);
        winProbCycleRef.current = winProbData.winProbability.cycle ?? winProbCycleRef.current;
      }
    } catch {
      // Keep existing state if recovery request fails transiently
    } finally {
      setWinProbUpdating(false);
    }
  }, [matchId, refreshDetails, refreshLeaderboard, refreshPredictions]);

  const handleChat = useCallback((message) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-80);
    });
  }, []);

  const handleLeaderboard = useCallback(
    (payload) => {
      if (Array.isArray(payload.leaderboard)) {
        setLeaderboard(payload.leaderboard);
      }
      void refreshPredictions();
    },
    [refreshPredictions]
  );

  const handleCommentary = useCallback((payload) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === payload.seq ? { ...b, commentary: payload.commentary, isAiCommentary: true } : b
      )
    );
  }, []);

  const { wsStatus } = useWebSocket({
    matchId,
    initialSince,
    enabled: wsEnabled,
    onBall: handleBall,
    onChat: handleChat,
    onLeaderboard: handleLeaderboard,
    onCommentary: handleCommentary,
    onWinProbability: handleWinProbability,
    onReconnect: handleReconnect,
  });

  return {
    match,
    balls,
    leaderboard,
    chatMessages,
    myPredictions,
    aiSummary,
    winProbability,
    winProbHistory,
    winProbLoading,
    winProbUpdating,
    loading,
    error,
    wsStatus,
    reload: loadInitial,
    refreshDetails,
    refreshPredictions,
    refreshLeaderboard,
    setChatMessages,
  };
}
