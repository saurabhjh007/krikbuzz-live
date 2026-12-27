import { useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getApiErrorMessage } from '../../services/api';
import { sendChatMessage } from '../../services/matchService';

export function FanChat({ matchId, messages = [] }) {
  const { isAuthenticated } = useAuth();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      await sendChatMessage(matchId, trimmed);
      setText('');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to send message.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="surface-card flex h-[420px] flex-col overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-[#38BDF8]" />
          <h3 className="text-sm font-semibold text-[#F8FAFC]">Fan Chat</h3>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#22C55E]" />
          AI Moderated
        </span>
      </div>

      <div className="custom-scroll flex-1 space-y-2.5 overflow-y-auto p-4">
        {messages.length === 0 ? (
          <p className="py-10 text-center text-xs text-[#94A3B8]">
            No messages yet. Start the conversation!
          </p>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className="rounded-xl bg-[#101827] px-3 py-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#38BDF8]">{msg.userName}</span>
                {msg.userRole === 'ADMIN' && (
                  <span className="rounded bg-[#22C55E]/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#22C55E]">
                    Admin
                  </span>
                )}
              </div>
              <p className="mt-0.5 break-words text-sm text-[#F8FAFC]">{msg.text}</p>
            </div>
          ))
        )}
      </div>

      <div className="border-t border-slate-700/40 bg-[#101827] p-3">
        {error && <p className="mb-2 text-xs text-red-400">{error}</p>}
        {isAuthenticated ? (
          <form onSubmit={handleSubmit} className="flex gap-2">
            <input
              type="text"
              maxLength={500}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="React to the match... (max 5 / 10s)"
              className="flex-1 rounded-lg border border-slate-700 bg-[#080E1A] px-3 py-2 text-sm text-[#F8FAFC] placeholder-[#94A3B8] focus:border-[#38BDF8] focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              aria-label="Send message"
              className="inline-flex items-center justify-center rounded-lg bg-[#38BDF8] px-3.5 py-2 text-[#080E1A] transition hover:bg-[#22b1f0] disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between text-xs text-[#94A3B8]">
            <span>Log in to join the live chat.</span>
            <Link to="/login" className="font-semibold text-[#22C55E] hover:underline">
              Log in →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
