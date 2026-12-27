import { Sparkles } from 'lucide-react';
import { getBallBadgeClasses } from '../../utils/formatters';

export function CommentaryFeed({ balls = [] }) {
  return (
    <div className="surface-card flex h-full flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
        <h3 className="text-sm font-semibold text-[#F8FAFC]">Ball-by-Ball Commentary</h3>
        <span className="text-xs text-[#94A3B8] tabular-nums">{balls.length} recent</span>
      </div>

      <div className="custom-scroll max-h-[460px] flex-1 divide-y divide-slate-800/70 overflow-y-auto">
        {balls.length === 0 ? (
          <div className="px-4 py-12 text-center text-sm text-[#94A3B8]">
            No deliveries recorded yet. Stay tuned for live commentary.
          </div>
        ) : (
          balls.map((ball) => (
            <div
              key={ball.seq}
              className="flex gap-3 px-4 py-3 transition hover:bg-[#101827]/60"
            >
              <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                <span className="text-xs font-semibold text-[#94A3B8] tabular-nums">
                  {ball.over}.{ball.ball}
                </span>
                <span
                  className={`flex h-7 min-w-[2rem] items-center justify-center rounded-md border px-1.5 text-[11px] font-bold tabular-nums ${getBallBadgeClasses(
                    ball
                  )}`}
                >
                  {ball.result}
                </span>
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                  <span className="font-medium text-[#F8FAFC]">{ball.bowler}</span>
                  <span>to</span>
                  <span className="font-medium text-[#F8FAFC]">{ball.batter}</span>
                  {ball.isAiCommentary && (
                    <span className="inline-flex items-center gap-1 rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]">
                      <Sparkles className="h-2.5 w-2.5" />
                      AI
                    </span>
                  )}
                </div>
                <p className="text-sm leading-relaxed text-slate-200">{ball.commentary}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
