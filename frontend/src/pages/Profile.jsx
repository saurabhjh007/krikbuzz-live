import { useEffect, useState } from 'react';
import { Shield, Target, User } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { fetchMyPredictions } from '../services/matchService';

export function Profile() {
  const { user } = useAuth();
  const [predictions, setPredictions] = useState([]);

  useEffect(() => {
    fetchMyPredictions('demo')
      .then(setPredictions)
      .catch(() => {});
  }, []);

  const scored = predictions.filter((p) => p.status === 'SCORED');
  const totalPoints = scored.reduce((sum, p) => sum + (p.points || 0), 0);
  const exactCount = scored.filter((p) => p.isExact).length;

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="surface-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#22C55E]/15 text-[#22C55E]">
            <User className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#F8FAFC]">{user?.name}</h1>
            <p className="text-sm text-[#94A3B8]">{user?.email}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-3 py-1 text-xs font-bold text-[#38BDF8]">
          <Shield className="h-3.5 w-3.5" />
          {user?.role}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="surface-card p-5">
          <div className="text-xs uppercase tracking-wider text-[#94A3B8]">Total Points</div>
          <div className="mt-1 text-3xl font-extrabold text-[#22C55E] tabular-nums">{totalPoints}</div>
        </div>
        <div className="surface-card p-5">
          <div className="text-xs uppercase tracking-wider text-[#94A3B8]">Predictions</div>
          <div className="mt-1 text-3xl font-extrabold text-[#F8FAFC] tabular-nums">{predictions.length}</div>
        </div>
        <div className="surface-card p-5">
          <div className="text-xs uppercase tracking-wider text-[#94A3B8]">Exact Hits</div>
          <div className="mt-1 text-3xl font-extrabold text-[#38BDF8] tabular-nums">{exactCount}</div>
        </div>
      </div>

      <div className="surface-card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-700/40 bg-[#101827] px-5 py-3">
          <Target className="h-4 w-4 text-[#22C55E]" />
          <h2 className="text-sm font-semibold text-[#F8FAFC]">Prediction History</h2>
        </div>
        {predictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#94A3B8]">
            You haven&apos;t submitted any predictions yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-800">
            {predictions.map((p) => (
              <div key={p._id} className="flex items-center justify-between px-5 py-3 text-sm">
                <div>
                  <span className="font-semibold text-[#F8FAFC] tabular-nums">
                    Innings {p.innings} · Over {p.over + 1}
                  </span>
                  <span className="ml-2 text-xs text-[#94A3B8]">Picked {p.bucket}</span>
                </div>
                {p.status === 'SCORED' ? (
                  <span className="font-bold text-[#22C55E] tabular-nums">
                    +{p.points} pts ({p.actualRuns} runs)
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-300">{p.status}</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
