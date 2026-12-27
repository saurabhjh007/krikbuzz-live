import { Activity, Info, Loader2, Sparkles, TrendingUp } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const IMPACT_STYLES = {
  positive: 'border-[#22C55E]/30 bg-[#22C55E]/10 text-[#22C55E]',
  negative: 'border-red-500/30 bg-red-500/10 text-red-400',
  pressure: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  neutral: 'border-slate-700/60 bg-[#101827] text-[#94A3B8]',
};

export function WinProbability({
  winProbability,
  history = [],
  loading = false,
  updating = false,
}) {
  const chartData = history.map((point) => ({
    label: `${point.overs}`,
    seq: point.seq,
    score: point.score,
    battingProb: point.battingTeamProbability,
    bowlingProb: point.bowlingTeamProbability,
  }));

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-700/40 bg-[#101827] px-4 py-3 sm:px-5">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-[#22C55E]" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">AI Win Probability Predictor</h3>
          <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium text-[#94A3B8]">
            Monte Carlo Simulation
          </span>
        </div>

        <div className="flex items-center gap-2">
          {updating && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#38BDF8]">
              <Loader2 className="h-3 w-3 animate-spin" />
              Updating...
            </span>
          )}
          {winProbability?.explanationSource === 'gemini' && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
              <Sparkles className="h-2.5 w-2.5" />
              Gemini Explained
            </span>
          )}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2.5 px-5 py-10 text-sm text-[#94A3B8]">
          <Loader2 className="h-5 w-5 animate-spin text-[#22C55E]" />
          Calculating win probability estimate...
        </div>
      ) : !winProbability ? (
        <div className="px-5 py-8 text-center text-sm text-[#94A3B8]">
          Win probability data is currently unavailable.
        </div>
      ) : !winProbability.available ? (
        <div className="space-y-4 p-5">
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-700/50 bg-[#101827] p-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                <Info className="h-3.5 w-3.5" />
                {winProbability.innings === 1 ? '1st Innings — Target Not Set' : 'Unavailable'}
              </div>
              <p className="text-sm leading-relaxed text-[#94A3B8]">
                {winProbability.unavailableReason}
              </p>
            </div>

            {winProbability.projectedScore !== null && winProbability.projectedScore !== undefined && (
              <div className="shrink-0 rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 px-4 py-3 text-center">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#22C55E]">
                  Simulated 1st Inn Proj.
                </div>
                <div className="text-2xl font-extrabold text-[#F8FAFC] tabular-nums">
                  {winProbability.projectedScore}
                </div>
              </div>
            )}
          </div>

          {winProbability.explanationFactors?.length > 0 && (
            <FactorPills factors={winProbability.explanationFactors} />
          )}

          <p className="text-[11px] text-[#94A3B8]">{winProbability.disclaimer}</p>
        </div>
      ) : (
        <div className="space-y-5 p-5">
          {/* Team Percentage Comparison */}
          <div className="space-y-2.5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#94A3B8]">
                  Chasing · {winProbability.battingTeam}
                </div>
                <div className="text-3xl font-extrabold text-[#22C55E] tabular-nums sm:text-4xl">
                  {winProbability.battingTeamProbability.toFixed(1)}%
                </div>
              </div>

              <div className="text-center text-[11px] text-[#94A3B8] tabular-nums">
                <div>{winProbability.currentScore} ({winProbability.overs} ov)</div>
                {winProbability.target && (
                  <div className="font-semibold text-[#F8FAFC]">Target {winProbability.target}</div>
                )}
              </div>

              <div className="text-right">
                <div className="text-xs font-medium text-[#94A3B8]">
                  Bowling · {winProbability.bowlingTeam}
                </div>
                <div className="text-3xl font-extrabold text-[#38BDF8] tabular-nums sm:text-4xl">
                  {winProbability.bowlingTeamProbability.toFixed(1)}%
                </div>
              </div>
            </div>

            {/* Horizontal Probability Comparison Bar */}
            <div
              className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#101827] p-0.5 ring-1 ring-slate-700/50"
              role="img"
              aria-label={`${winProbability.battingTeam} ${winProbability.battingTeamProbability}% vs ${winProbability.bowlingTeam} ${winProbability.bowlingTeamProbability}%`}
            >
              <div
                className="h-full rounded-l-full bg-[#22C55E] transition-all duration-500"
                style={{ width: `${winProbability.battingTeamProbability}%` }}
              />
              <div
                className="h-full rounded-r-full bg-[#38BDF8] transition-all duration-500"
                style={{ width: `${winProbability.bowlingTeamProbability}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#94A3B8] tabular-nums">
              <span>
                Need {winProbability.runsRemaining} off {winProbability.ballsRemaining}b ·{' '}
                {winProbability.wicketsRemaining} wkts left
              </span>
              {winProbability.tieProbability > 0 && winProbability.outcomes ? (
                <span>
                  Win share (ties split 50/50) · Mutually exclusive:{' '}
                  {winProbability.outcomes.battingWin.toFixed(1)}% /{' '}
                  {winProbability.outcomes.tie.toFixed(1)}% tie /{' '}
                  {winProbability.outcomes.bowlingWin.toFixed(1)}%
                </span>
              ) : winProbability.tieProbability > 0 ? (
                <span>Win share (ties {winProbability.tieProbability.toFixed(1)}% split 50/50)</span>
              ) : null}
            </div>
          </div>

          {/* Short Factor Explanation */}
          <div className="space-y-3 rounded-xl border border-slate-700/40 bg-[#101827] p-3.5">
            <div className="flex items-start gap-2.5">
              <Activity className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
              <p className="text-xs leading-relaxed text-slate-200 sm:text-sm">
                {winProbability.explanation}
              </p>
            </div>
            {winProbability.explanationFactors?.length > 0 && (
              <FactorPills factors={winProbability.explanationFactors} />
            )}
          </div>

          {/* Historical Probability Trend Chart (Actual Stored/Received Snapshots Only) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span className="font-semibold uppercase tracking-wider">
                Win Probability Trend ({winProbability.battingTeam})
              </span>
              <span className="tabular-nums">{chartData.length} snapshot(s)</span>
            </div>

            {chartData.length < 2 ? (
              <div className="flex h-36 items-center justify-center rounded-xl bg-[#101827] px-4 text-center text-xs text-[#94A3B8]">
                Trend chart populates automatically as deliveries are recorded during the chase.
              </div>
            ) : (
              <div className="h-44 w-full rounded-xl bg-[#101827] p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="winProbFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22C55E" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#22C55E" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: '#94A3B8', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      tick={{ fill: '#94A3B8', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <ReferenceLine y={50} stroke="rgba(148,163,184,0.35)" strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#080E1A',
                        border: '1px solid rgba(148,163,184,0.25)',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                      formatter={(value, _name, item) => [
                        `${Number(value).toFixed(1)}% (${item.payload.score})`,
                        winProbability.battingTeam,
                      ]}
                      labelFormatter={(label) => `Over ${label}`}
                    />
                    <Area
                      type="monotone"
                      dataKey="battingProb"
                      stroke="#22C55E"
                      strokeWidth={2}
                      fill="url(#winProbFill)"
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <p className="text-[11px] text-[#94A3B8]">{winProbability.disclaimer}</p>
        </div>
      )}
    </section>
  );
}

function FactorPills({ factors }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {factors.map((factor) => (
        <span
          key={factor.label}
          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
            IMPACT_STYLES[factor.impact] || IMPACT_STYLES.neutral
          }`}
        >
          <span className="opacity-80">{factor.label}:</span>
          <strong className="font-semibold">{factor.value}</strong>
        </span>
      ))}
    </div>
  );
}
