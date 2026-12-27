import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Bot, Radio, ShieldCheck, Target, Trophy } from 'lucide-react';
import { fetchMatches } from '../services/matchService';
import { formatRate, formatScore } from '../utils/formatters';

const FEATURES = [
  {
    icon: Radio,
    title: 'Gapless WebSocket Stream',
    desc: 'Native /ws stream with monotonic sequence numbers and automatic reconnect replay.',
  },
  {
    icon: Target,
    title: 'Over Predictions',
    desc: 'Pick run buckets before each over locks and compete on the live ranked leaderboard.',
  },
  {
    icon: Bot,
    title: 'Grounded Match AI',
    desc: 'Ask natural questions answered strictly from verified MongoDB match statistics.',
  },
  {
    icon: ShieldCheck,
    title: 'Moderated Fan Chat',
    desc: 'Real-time fan discussion protected by rate limiting and AI moderation.',
  },
];

export function Home() {
  const [matches, setMatches] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchMatches()
      .then((list) => {
        if (active) setMatches(list);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const demoMatch = matches.find((m) => m.matchId === 'demo') || matches[0];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-16">
      <section className="grid items-center gap-10 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-7">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#22C55E]/30 bg-[#22C55E]/10 px-3 py-1 text-xs font-semibold text-[#22C55E]">
            <span className="h-2 w-2 rounded-full bg-[#22C55E] live-dot" />
            Live T20 Simulation Active
          </span>

          <h1 className="text-4xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-5xl lg:text-6xl">
            Every ball. Zero lag.{' '}
            <span className="text-[#22C55E]">AI-powered</span> cricket.
          </h1>

          <p className="max-w-xl text-base leading-relaxed text-[#94A3B8] sm:text-lg">
            Follow ball-by-ball action over native WebSockets, predict upcoming overs, chat
            with fans, and ask grounded AI questions powered by real stored match data.
          </p>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/match/demo"
              className="inline-flex items-center gap-2 rounded-xl bg-[#22C55E] px-5 py-3 text-sm font-bold text-[#080E1A] transition hover:bg-[#1ea850]"
            >
              <Activity className="h-4 w-4" />
              Open Live Match Centre
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/leaderboard"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#151F30] px-5 py-3 text-sm font-semibold text-[#F8FAFC] transition hover:border-slate-500"
            >
              <Trophy className="h-4 w-4 text-[#38BDF8]" />
              Leaderboard
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="surface-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-700/40 bg-[#101827] px-5 py-3">
              <span className="text-xs font-bold uppercase tracking-wider text-[#22C55E]">
                Featured Match
              </span>
              <span className="text-xs text-[#94A3B8]">matchId: demo</span>
            </div>

            {loading ? (
              <div className="p-6 text-sm text-[#94A3B8]">Fetching live scoreboard...</div>
            ) : demoMatch ? (
              <div className="space-y-4 p-6">
                <div className="text-sm font-medium text-[#94A3B8]">{demoMatch.title}</div>
                <div className="flex items-baseline justify-between">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-[#38BDF8]">
                      {demoMatch.battingTeam}
                    </div>
                    <div className="text-4xl font-extrabold text-[#F8FAFC] tabular-nums">
                      {formatScore(demoMatch.runs, demoMatch.wickets)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-[#94A3B8]">Overs</div>
                    <div className="text-2xl font-bold text-[#F8FAFC] tabular-nums">
                      {demoMatch.overs}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 border-t border-slate-800 pt-4 text-xs">
                  <div>
                    <span className="text-[#94A3B8]">Current RR</span>
                    <div className="text-base font-bold text-[#22C55E] tabular-nums">
                      {formatRate(demoMatch.runRate)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[#94A3B8]">Status</span>
                    <div className="text-base font-bold text-[#F8FAFC]">{demoMatch.status}</div>
                  </div>
                </div>

                <Link
                  to={`/match/${demoMatch.matchId}`}
                  className="block w-full rounded-lg bg-[#101827] py-2.5 text-center text-sm font-semibold text-[#38BDF8] transition hover:bg-[#1E293B]"
                >
                  Watch Live Feed →
                </Link>
              </div>
            ) : (
              <div className="space-y-3 p-6">
                <p className="text-sm text-[#94A3B8]">
                  Start the backend server to launch the continuous demo match simulation.
                </p>
                <Link
                  to="/match/demo"
                  className="inline-block text-sm font-semibold text-[#22C55E] hover:underline"
                >
                  Go to Match Centre →
                </Link>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((feature) => {
          const Icon = feature.icon;
          return (
            <div key={feature.title} className="surface-card space-y-3 p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#22C55E]/15 text-[#22C55E]">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-[#F8FAFC]">{feature.title}</h3>
              <p className="text-sm leading-relaxed text-[#94A3B8]">{feature.desc}</p>
            </div>
          );
        })}
      </section>
    </div>
  );
}
