import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Lock, Target } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage } from '../../services/api';
import { submitPrediction } from '../../services/matchService';

const BUCKETS = [
  { id: '0-5', label: '0–5', hint: 'Tight over' },
  { id: '6-10', label: '6–10', hint: 'Balanced' },
  { id: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionPanel({ match, myPredictions = [], onSubmitted }) {
  const { isAuthenticated } = useAuth();
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  if (!match) return null;

  // Next upcoming over index (0-based): strictly after the currently started/bowled over
  const currentInnings = match.currentInnings;
  const currentOverStarted =
    match.legalBalls % 6 > 0 || (match.overSummaries?.some((o) => o.over === Math.floor(match.legalBalls / 6)) ?? false);
  const targetOver = Math.floor(match.legalBalls / 6) + (currentOverStarted ? 1 : 0);
  const isOverAvailable = match.status !== 'COMPLETED' && targetOver < match.oversLimit;

  const existingForTarget = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === targetOver && p.cycle === match.cycle
  );

  const handleSubmit = async () => {
    if (!isOverAvailable || existingForTarget) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await submitPrediction(match.matchId, {
        innings: currentInnings,
        over: targetOver,
        bucket: selectedBucket,
      });
      setFeedback({ type: 'success', text: `Prediction locked for Over ${targetOver + 1}: ${selectedBucket}` });
      await onSubmitted?.();
    } catch (error) {
      setFeedback({ type: 'error', text: getApiErrorMessage(error, 'Failed to submit prediction.') });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
        <div className="flex items-center gap-2">
          <Target className="h-4 w-4 text-[#22C55E]" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Predict Next Over</h3>
        </div>
        <span className="rounded-md bg-[#151F30] px-2 py-0.5 text-[11px] font-semibold text-[#38BDF8] tabular-nums">
          {isOverAvailable ? `Inn ${currentInnings} · Over ${targetOver + 1}` : 'Closed'}
        </span>
      </div>

      <div className="space-y-4 p-4">
        <p className="text-xs text-[#94A3B8]">
          Exact bucket: <strong className="text-[#22C55E]">10 pts</strong> · Adjacent:{' '}
          <strong className="text-[#38BDF8]">3 pts</strong> · Miss: 0 pts
        </p>

        {!isAuthenticated ? (
          <div className="surface-subtle rounded-xl p-4 text-center">
            <p className="text-xs text-[#94A3B8]">Sign in to submit predictions and climb the leaderboard.</p>
            <Link
              to="/login"
              className="mt-3 inline-block rounded-lg bg-[#22C55E] px-4 py-2 text-xs font-semibold text-[#080E1A] hover:bg-[#1ea850]"
            >
              Log in to predict
            </Link>
          </div>
        ) : !isOverAvailable ? (
          <div className="surface-subtle flex items-center gap-2 rounded-xl p-3.5 text-xs text-[#94A3B8]">
            <Lock className="h-4 w-4 shrink-0" />
            No upcoming overs remaining in this innings.
          </div>
        ) : existingForTarget ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#22C55E]/30 bg-[#22C55E]/10 p-3.5 text-sm text-[#22C55E]">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>
              Picked <strong>{existingForTarget.bucket}</strong> for Over {targetOver + 1} (
              {existingForTarget.status})
            </span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2">
              {BUCKETS.map((bucket) => {
                const active = selectedBucket === bucket.id;
                return (
                  <button
                    key={bucket.id}
                    type="button"
                    onClick={() => setSelectedBucket(bucket.id)}
                    className={`rounded-xl border px-3 py-3 text-center transition ${
                      active
                        ? 'border-[#22C55E] bg-[#22C55E]/15 text-[#22C55E]'
                        : 'border-slate-700/60 bg-[#101827] text-[#F8FAFC] hover:border-slate-500'
                    }`}
                  >
                    <div className="text-base font-bold tabular-nums">{bucket.label}</div>
                    <div className="text-[10px] text-[#94A3B8]">{bucket.hint}</div>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="w-full rounded-lg bg-[#22C55E] py-2.5 text-sm font-semibold text-[#080E1A] transition hover:bg-[#1ea850] disabled:opacity-60"
            >
              {submitting ? 'Submitting...' : `Lock "${selectedBucket}" for Over ${targetOver + 1}`}
            </button>
          </>
        )}

        {feedback && (
          <p
            className={`text-xs font-medium ${
              feedback.type === 'success' ? 'text-[#22C55E]' : 'text-red-400'
            }`}
          >
            {feedback.text}
          </p>
        )}

        {isAuthenticated && myPredictions.length > 0 && (
          <div className="border-t border-slate-800 pt-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              Your Recent Picks
            </div>
            <div className="space-y-1.5">
              {myPredictions.slice(0, 4).map((p) => (
                <div
                  key={p._id}
                  className="flex items-center justify-between rounded-lg bg-[#101827] px-3 py-2 text-xs"
                >
                  <span className="text-[#94A3B8] tabular-nums">
                    Inn {p.innings} · Ov {p.over + 1} ·{' '}
                    <strong className="text-[#F8FAFC]">{p.bucket}</strong>
                  </span>
                  {p.status === 'SCORED' ? (
                    <span
                      className={`font-bold tabular-nums ${
                        p.points === 10
                          ? 'text-[#22C55E]'
                          : p.points === 3
                            ? 'text-[#38BDF8]'
                            : 'text-[#94A3B8]'
                      }`}
                    >
                      +{p.points} pts ({p.actualRuns}r)
                    </span>
                  ) : (
                    <span className="font-medium text-amber-300">{p.status}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
