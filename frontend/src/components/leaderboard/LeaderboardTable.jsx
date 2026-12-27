import { Trophy } from 'lucide-react';

export function LeaderboardTable({ rows = [], compact = false }) {
  const visible = compact ? rows.slice(0, 6) : rows;

  return (
    <div className="surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
        <div className="flex items-center gap-2">
          <Trophy className="h-4 w-4 text-[#22C55E]" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Prediction Leaderboard</h3>
        </div>
        <span className="text-xs text-[#94A3B8] tabular-nums">{rows.length} fans</span>
      </div>

      {visible.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-[#94A3B8]">
          No scored predictions yet. Predict an upcoming over to take the #1 spot.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-[#94A3B8]">
                <th className="px-4 py-2.5">#</th>
                <th className="px-2 py-2.5">Fan</th>
                <th className="px-2 py-2.5 text-right">Pts</th>
                <th className="px-2 py-2.5 text-right">Exact</th>
                <th className="px-4 py-2.5 text-right">Acc</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {visible.map((row) => (
                <tr key={row.userId} className="hover:bg-[#101827]/50">
                  <td className="px-4 py-2.5 font-bold tabular-nums text-[#94A3B8]">
                    {row.rank === 1 ? (
                      <span className="text-amber-400">1</span>
                    ) : (
                      row.rank
                    )}
                  </td>
                  <td className="px-2 py-2.5 font-medium text-[#F8FAFC]">{row.name}</td>
                  <td className="px-2 py-2.5 text-right font-bold text-[#22C55E] tabular-nums">
                    {row.totalPoints}
                  </td>
                  <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">
                    {row.correctPredictions}
                  </td>
                  <td className="px-4 py-2.5 text-right text-[#38BDF8] tabular-nums">
                    {row.accuracy}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
