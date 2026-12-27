import { Flame, Target } from 'lucide-react';
import { formatRate, formatScore, getBallBadgeClasses } from '../../utils/formatters';
import { ConnectionBadge } from '../common/ConnectionBadge';

export function ScoreHero({ match, balls, wsStatus }) {
  if (!match) return null;

  const recentBalls = [...balls].slice(0, 12).reverse();
  const isCompleted = match.status === 'COMPLETED';
  const runsNeeded = match.target ? Math.max(0, match.target - match.runs) : null;
  const ballsRemaining = match.oversLimit ? Math.max(0, match.oversLimit * 6 - match.legalBalls) : null;

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-700/40 bg-[#101827] px-5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
              isCompleted
                ? 'bg-slate-700/50 text-[#F8FAFC]'
                : 'bg-[#22C55E]/15 text-[#22C55E]'
            }`}
          >
            {!isCompleted && <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E] live-dot" />}
            {isCompleted ? 'Completed' : 'Live'}
          </span>
          <span className="text-xs font-medium text-[#94A3B8]">
            {match.format} · {match.oversLimit} Overs · Innings {match.currentInnings}
          </span>
        </div>
        <ConnectionBadge status={wsStatus} />
      </div>

      <div className="p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
          <div className="space-y-3">
            <div className="text-sm font-medium text-[#94A3B8]">
              {match.battingTeam} <span className="mx-1.5 text-slate-600">vs</span> {match.bowlingTeam}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <div className="text-5xl font-extrabold tracking-tight text-[#F8FAFC] tabular-nums sm:text-6xl">
                {formatScore(match.runs, match.wickets)}
              </div>
              <div className="text-xl font-semibold text-[#38BDF8] tabular-nums sm:text-2xl">
                ({match.overs} ov)
              </div>
            </div>

            {isCompleted && match.result ? (
              <div className="inline-flex items-center gap-2 rounded-lg bg-[#22C55E]/15 px-3 py-1.5 text-sm font-semibold text-[#22C55E]">
                <Flame className="h-4 w-4" />
                {match.result}
              </div>
            ) : match.target ? (
              <div className="inline-flex flex-wrap items-center gap-2 rounded-lg bg-[#38BDF8]/10 px-3 py-1.5 text-sm text-[#38BDF8]">
                <Target className="h-4 w-4" />
                <span>
                  Target <strong className="tabular-nums">{match.target}</strong> · Need{' '}
                  <strong className="tabular-nums">{runsNeeded}</strong> runs in{' '}
                  <strong className="tabular-nums">{ballsRemaining}</strong> balls
                </span>
              </div>
            ) : (
              <p className="text-sm text-[#94A3B8]">
                {match.battingTeam} batting first · Extras:{' '}
                <span className="font-semibold text-[#F8FAFC] tabular-nums">
                  {match.extras?.total ?? 0}
                </span>
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Metric label="CRR" value={formatRate(match.runRate)} accent />
            <Metric
              label={match.target ? 'RRR' : 'Extras'}
              value={match.target ? formatRate(match.requiredRunRate) : `${match.extras?.total ?? 0}`}
            />
            <Metric
              label="Inn 1"
              value={
                match.inningsScores?.[0]
                  ? `${match.inningsScores[0].runs}/${match.inningsScores[0].wickets}`
                  : '—'
              }
            />
            <Metric
              label="Inn 2"
              value={
                match.inningsScores?.[1]
                  ? `${match.inningsScores[1].runs}/${match.inningsScores[1].wickets}`
                  : '—'
              }
            />
          </div>
        </div>

        <div className="mt-6 border-t border-slate-700/40 pt-4">
          <div className="mb-2 flex items-center justify-between text-xs text-[#94A3B8]">
            <span className="font-semibold uppercase tracking-wider">Recent Deliveries</span>
            <span className="tabular-nums">Seq #{balls[0]?.seq ?? 0}</span>
          </div>
          {recentBalls.length === 0 ? (
            <p className="text-xs text-[#94A3B8]">Waiting for the first delivery...</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {recentBalls.map((ball) => (
                <div
                  key={ball.seq}
                  title={`${ball.over}.${ball.ball} — ${ball.commentary}`}
                  className={`flex h-9 min-w-[2.25rem] items-center justify-center rounded-lg border px-2 text-xs font-bold tabular-nums transition ${getBallBadgeClasses(
                    ball
                  )}`}
                >
                  {ball.result}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Metric({ label, value, accent = false }) {
  return (
    <div className="surface-subtle rounded-xl px-3.5 py-2.5">
      <div className="text-[11px] font-medium uppercase tracking-wider text-[#94A3B8]">
        {label}
      </div>
      <div
        className={`mt-0.5 text-lg font-bold tabular-nums ${
          accent ? 'text-[#22C55E]' : 'text-[#F8FAFC]'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
