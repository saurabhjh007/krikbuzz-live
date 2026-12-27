export function formatOvers(legalBalls) {
  if (typeof legalBalls === 'string') return legalBalls;
  const safe = Math.max(0, Math.trunc(legalBalls || 0));
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function formatScore(runs, wickets) {
  return `${runs ?? 0}/${wickets ?? 0}`;
}

export function formatRate(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return '—';
  }
  return Number(value).toFixed(2);
}

export function formatOverLabel(overIndex) {
  return `${(overIndex ?? 0) + 1}`;
}

export function getBallBadgeClasses(ball) {
  if (ball?.isWicket) {
    return 'bg-red-500/20 text-red-400 border-red-500/40';
  }
  if (ball?.batRuns === 6) {
    return 'bg-[#38BDF8]/20 text-[#38BDF8] border-[#38BDF8]/40';
  }
  if (ball?.batRuns === 4) {
    return 'bg-[#22C55E]/20 text-[#22C55E] border-[#22C55E]/40';
  }
  if (ball?.extraType === 'wide' || ball?.extraType === 'no-ball') {
    return 'bg-amber-500/20 text-amber-300 border-amber-500/35';
  }
  if (ball?.extraType === 'bye' || ball?.extraType === 'leg-bye') {
    return 'bg-slate-600/30 text-slate-200 border-slate-500/35';
  }
  if (ball?.runs === 0) {
    return 'bg-[#101827] text-[#94A3B8] border-slate-700/60';
  }
  return 'bg-slate-700/40 text-[#F8FAFC] border-slate-600/40';
}

export function buildWsUrl(matchId, since = 0) {
  const explicitWsBase = (import.meta.env.VITE_WS_BASE_URL || '').trim().replace(/\/+$/, '');
  const query = `?matchId=${encodeURIComponent(matchId)}&since=${Math.max(0, Math.trunc(since || 0))}`;

  if (explicitWsBase) {
    return `${explicitWsBase}/ws${query}`;
  }

  const explicitApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim();
  if (explicitApiBase && /^https?:\/\//i.test(explicitApiBase)) {
    const parsed = new URL(explicitApiBase);
    const protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${parsed.host}/ws${query}`;
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws${query}`;
}
