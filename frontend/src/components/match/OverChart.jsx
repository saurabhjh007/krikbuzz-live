import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export function OverChart({ overSummaries = [] }) {
  const data = overSummaries.map((o) => ({
    name: `Ov ${o.displayOver}`,
    runs: o.runs,
    wickets: o.wickets,
    bowler: o.bowler,
  }));

  return (
    <div className="surface-card p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Runs Per Over</h3>
          <p className="text-xs text-[#94A3B8]">
            Overs with wickets highlighted in coral red
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-[#94A3B8]">
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-[#22C55E]" /> Runs
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-sm bg-red-400" /> Wicket over
          </span>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg bg-[#101827] text-xs text-[#94A3B8]">
          Over-by-over chart will appear once deliveries begin.
        </div>
      ) : (
        <div className="h-52 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
              <CartesianGrid stroke="rgba(148,163,184,0.12)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="name"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                cursor={{ fill: 'rgba(56, 189, 248, 0.08)' }}
                contentStyle={{
                  backgroundColor: '#101827',
                  border: '1px solid rgba(148,163,184,0.22)',
                  borderRadius: '10px',
                  fontSize: '12px',
                  color: '#F8FAFC',
                }}
                formatter={(value, _name, item) => [
                  `${value} runs${item.payload.wickets ? ` · ${item.payload.wickets}W` : ''}`,
                  item.payload.bowler,
                ]}
              />
              <Bar dataKey="runs" radius={[6, 6, 0, 0]} maxBarSize={36}>
                {data.map((entry) => (
                  <Cell
                    key={entry.name}
                    fill={entry.wickets > 0 ? '#f87171' : '#22C55E'}
                  />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
