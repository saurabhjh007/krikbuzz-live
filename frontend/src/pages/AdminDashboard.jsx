import { useState } from 'react';
import { Play, Shield, Square, StepForward } from 'lucide-react';
import { getApiErrorMessage } from '../services/api';
import { triggerAdminSimulation } from '../services/matchService';

export function AdminDashboard() {
  const [matchId, setMatchId] = useState('demo');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const runAction = async (action) => {
    setLoading(true);
    setError(null);
    try {
      const data = await triggerAdminSimulation(matchId, action);
      setResult(data);
    } catch (err) {
      setError(getApiErrorMessage(err, `Failed to execute "${action}".`));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#22C55E]/15 text-[#22C55E]">
          <Shield className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-[#F8FAFC]">Admin Simulator Console</h1>
          <p className="text-sm text-[#94A3B8]">Server-authorized controls for match simulation.</p>
        </div>
      </div>

      <div className="surface-card space-y-5 p-6">
        <label className="block space-y-1.5 text-sm">
          <span className="text-[#94A3B8]">Match ID</span>
          <input
            type="text"
            value={matchId}
            onChange={(e) => setMatchId(e.target.value)}
            className="w-full max-w-xs rounded-lg border border-slate-700 bg-[#080E1A] px-3.5 py-2 text-[#F8FAFC] focus:border-[#22C55E] focus:outline-none"
          />
        </label>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={() => runAction('step')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#22C55E] px-4 py-2.5 text-sm font-bold text-[#080E1A] transition hover:bg-[#1ea850] disabled:opacity-60"
          >
            <StepForward className="h-4 w-4" />
            Simulate 1 Ball
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => runAction('start')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#38BDF8]/15 px-4 py-2.5 text-sm font-semibold text-[#38BDF8] transition hover:bg-[#38BDF8]/25 disabled:opacity-60"
          >
            <Play className="h-4 w-4" />
            Start Loop
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => runAction('stop')}
            className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-sm font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-60"
          >
            <Square className="h-4 w-4" />
            Stop Loop
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-400">
            {error}
          </div>
        )}

        {result && (
          <pre className="custom-scroll max-h-80 overflow-auto rounded-xl bg-[#080E1A] p-4 text-xs text-slate-300">
            {JSON.stringify(result, null, 2)}
          </pre>
        )}
      </div>
    </div>
  );
}
