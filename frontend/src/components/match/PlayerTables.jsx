import { formatRate } from '../../utils/formatters';

export function PlayerTables({ match }) {
  if (!match) return null;

  const batters = match.activeBatters || [];
  const bowlers = match.activeBowlers || [];
  const currentNames = new Set((match.currentBatters || []).map((b) => b.name));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Batting — {match.battingTeam}</h3>
          <span className="text-xs text-[#94A3B8]">Innings {match.currentInnings}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-[#94A3B8]">
                <th className="px-4 py-2.5">Batter</th>
                <th className="px-2 py-2.5 text-right">R</th>
                <th className="px-2 py-2.5 text-right">B</th>
                <th className="px-2 py-2.5 text-right">4s</th>
                <th className="px-2 py-2.5 text-right">6s</th>
                <th className="px-4 py-2.5 text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {batters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-[#94A3B8]">
                    No batting records yet.
                  </td>
                </tr>
              ) : (
                batters.map((b) => {
                  const atCrease = currentNames.has(b.name) && !b.isOut;
                  return (
                    <tr
                      key={b.name}
                      className={atCrease ? 'bg-[#22C55E]/[0.05]' : ''}
                    >
                      <td className="px-4 py-2.5 font-medium text-[#F8FAFC]">
                        <div className="flex items-center gap-1.5">
                          <span>{b.name}</span>
                          {atCrease && (
                            <span className="text-[11px] font-bold text-[#22C55E]">*</span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#94A3B8]">
                          {b.isOut ? b.dismissalType || 'out' : atCrease ? 'batting' : 'not out'}
                        </div>
                      </td>
                      <td className="px-2 py-2.5 text-right font-bold tabular-nums">{b.runs}</td>
                      <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.balls}</td>
                      <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.fours}</td>
                      <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.sixes}</td>
                      <td className="px-4 py-2.5 text-right text-[#38BDF8] tabular-nums">
                        {formatRate(b.strikeRate)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="surface-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Bowling — {match.bowlingTeam}</h3>
          <span className="text-xs text-[#94A3B8]">
            {match.currentBowler ? `Active: ${match.currentBowler.name}` : '—'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-[#94A3B8]">
                <th className="px-4 py-2.5">Bowler</th>
                <th className="px-2 py-2.5 text-right">O</th>
                <th className="px-2 py-2.5 text-right">R</th>
                <th className="px-2 py-2.5 text-right">W</th>
                <th className="px-4 py-2.5 text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {bowlers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-[#94A3B8]">
                    No bowling records yet.
                  </td>
                </tr>
              ) : (
                bowlers.map((b) => {
                  const isActive = match.currentBowler?.name === b.name;
                  return (
                    <tr key={b.name} className={isActive ? 'bg-[#38BDF8]/[0.05]' : ''}>
                      <td className="px-4 py-2.5 font-medium text-[#F8FAFC]">
                        {b.name}
                        {isActive && (
                          <span className="ml-1.5 text-[11px] font-bold text-[#38BDF8]">●</span>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">{b.overs}</td>
                      <td className="px-2 py-2.5 text-right text-[#94A3B8] tabular-nums">
                        {b.runsConceded}
                      </td>
                      <td className="px-2 py-2.5 text-right font-bold text-[#22C55E] tabular-nums">
                        {b.wickets}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#38BDF8] tabular-nums">
                        {formatRate(b.economy)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
