import { api } from './api';

export async function fetchMatches() {
  const { data } = await api.get('/matches');
  return data.matches || [];
}

export async function fetchMatchDetails(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/details`);
  return data.match;
}

export async function fetchBallsSince(matchId, since = 0) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/balls`, {
    params: { since },
  });
  return data.balls || [];
}

export async function submitPrediction(matchId, { innings, over, bucket }) {
  const { data } = await api.post(`/matches/${encodeURIComponent(matchId)}/predictions`, {
    innings,
    over,
    bucket,
  });
  return data.prediction;
}

export async function fetchMyPredictions(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/predictions/me`);
  return data.predictions || [];
}

export async function fetchLeaderboard(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/leaderboard`);
  return data.leaderboard || [];
}

export async function fetchChatMessages(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/chat`);
  return data.messages || [];
}

export async function sendChatMessage(matchId, text) {
  const { data } = await api.post(`/matches/${encodeURIComponent(matchId)}/chat`, { text });
  return data.message;
}

export async function askMatchAI(matchId, question) {
  const response = await api.post(`/matches/${encodeURIComponent(matchId)}/ask`, { question });
  return {
    answer: response.data.answer,
    source: response.headers?.['x-ai-source'] || 'verified',
  };
}

export async function fetchMatchSummary(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/summary`);
  return data;
}

export async function fetchWinProbability(matchId) {
  const { data } = await api.get(`/matches/${encodeURIComponent(matchId)}/win-probability`);
  return data;
}

export async function triggerAdminSimulation(matchId, action = 'step') {
  const { data } = await api.post(`/matches/${encodeURIComponent(matchId)}/simulate`, { action });
  return data;
}
