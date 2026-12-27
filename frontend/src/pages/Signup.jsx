import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { getApiErrorMessage } from '../services/api';

export function Signup() {
  const { signup } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await signup({ name, email, password });
      navigate('/match/demo', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex max-w-md flex-col px-4 py-14">
      <div className="surface-card space-y-6 p-6 sm:p-8">
        <div className="space-y-1 text-center">
          <h1 className="text-2xl font-bold text-[#F8FAFC]">Create your fan account</h1>
          <p className="text-sm text-[#94A3B8]">Compete on live over predictions and join fan chat.</p>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block space-y-1.5 text-sm">
            <span className="text-[#94A3B8]">Display Name</span>
            <input
              type="text"
              required
              minLength={2}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Cricket Fan"
              className="w-full rounded-lg border border-slate-700 bg-[#080E1A] px-3.5 py-2.5 text-[#F8FAFC] placeholder-slate-500 focus:border-[#22C55E] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <span className="text-[#94A3B8]">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="fan@example.com"
              className="w-full rounded-lg border border-slate-700 bg-[#080E1A] px-3.5 py-2.5 text-[#F8FAFC] placeholder-slate-500 focus:border-[#22C55E] focus:outline-none"
            />
          </label>

          <label className="block space-y-1.5 text-sm">
            <span className="text-[#94A3B8]">Password (min 8 characters)</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="password123"
              className="w-full rounded-lg border border-slate-700 bg-[#080E1A] px-3.5 py-2.5 text-[#F8FAFC] placeholder-slate-500 focus:border-[#22C55E] focus:outline-none"
            />
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#22C55E] py-2.5 text-sm font-bold text-[#080E1A] transition hover:bg-[#1ea850] disabled:opacity-60"
          >
            <UserPlus className="h-4 w-4" />
            {submitting ? 'Creating account...' : 'Sign up'}
          </button>
        </form>

        <p className="text-center text-xs text-[#94A3B8]">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-[#22C55E] hover:underline">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
}
