import { useState } from 'react';
import { Bot, Send, Sparkles } from 'lucide-react';
import { getApiErrorMessage } from '../../services/api';
import { askMatchAI } from '../../services/matchService';

const QUICK_QUESTIONS = [
  'What is the current score?',
  'Who scored the most runs?',
  'Which bowler has taken the most wickets?',
  'What happened in the last over?',
];

export function AskMatchPanel({ matchId, aiSummary }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [history, setHistory] = useState([]);

  const submitQuestion = async (q) => {
    const clean = q.trim();
    if (!clean || loading) return;

    setLoading(true);
    setError(null);
    setQuestion('');

    try {
      const { answer, source } = await askMatchAI(matchId, clean);
      setHistory((prev) => [{ id: Date.now(), question: clean, answer, source }, ...prev].slice(0, 6));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to reach AI Match Assistant.'));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <div className="surface-card overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-[#22C55E]" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Ask the Match AI</h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded bg-[#22C55E]/15 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
          <Sparkles className="h-2.5 w-2.5" />
          Grounded
        </span>
      </div>

      <div className="space-y-4 p-4">
        {aiSummary?.summary && (
          <div className="rounded-xl border border-[#38BDF8]/25 bg-[#38BDF8]/[0.06] p-3 text-xs leading-relaxed text-slate-200">
            <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[#38BDF8]">
              Live Summary
            </div>
            {aiSummary.summary}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {QUICK_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={loading}
              onClick={() => submitQuestion(q)}
              className="rounded-full border border-slate-700/70 bg-[#101827] px-2.5 py-1 text-[11px] text-[#94A3B8] transition hover:border-[#22C55E]/50 hover:text-[#F8FAFC]"
            >
              {q}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="flex gap-2">
          <input
            type="text"
            maxLength={400}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, batters, overs..."
            className="flex-1 rounded-lg border border-slate-700 bg-[#080E1A] px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#22C55E] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex items-center justify-center rounded-lg bg-[#22C55E] px-3.5 py-2 text-[#080E1A] transition hover:bg-[#1ea850] disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>

        {error && <p className="text-xs text-red-400">{error}</p>}

        {loading && (
          <p className="text-xs text-[#38BDF8]">Checking verified match records...</p>
        )}

        {history.length > 0 && (
          <div className="custom-scroll max-h-64 space-y-2.5 overflow-y-auto">
            {history.map((item) => (
              <div key={item.id} className="space-y-1 rounded-xl bg-[#101827] p-3 text-xs">
                <div className="font-semibold text-[#38BDF8]">Q: {item.question}</div>
                <p className="leading-relaxed text-[#F8FAFC]">{item.answer}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
