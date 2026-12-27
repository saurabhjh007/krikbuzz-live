import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { BarChart3, Bot, MessageSquare, Target, Trophy } from 'lucide-react';
import { AskMatchPanel } from '../components/ai/AskMatchPanel';
import { FanChat } from '../components/chat/FanChat';
import { CommentaryFeed } from '../components/commentary/CommentaryFeed';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { LeaderboardTable } from '../components/leaderboard/LeaderboardTable';
import { OverChart } from '../components/match/OverChart';
import { PlayerTables } from '../components/match/PlayerTables';
import { WinProbability } from '../components/match/WinProbability';
import { PredictionPanel } from '../components/predictions/PredictionPanel';
import { ScoreHero } from '../components/scoreboard/ScoreHero';
import { useMatch } from '../hooks/useMatch';

const MOBILE_TABS = [
  { id: 'live', label: 'Live', icon: BarChart3 },
  { id: 'predict', label: 'Predict', icon: Target },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'ai', label: 'Ask AI', icon: Bot },
  { id: 'ranks', label: 'Ranks', icon: Trophy },
];

export function MatchCentre() {
  const { id } = useParams();
  const matchId = (id || 'demo').toLowerCase();
  const [mobileTab, setMobileTab] = useState('live');

  const {
    match,
    balls,
    leaderboard,
    chatMessages,
    myPredictions,
    aiSummary,
    winProbability,
    winProbHistory,
    winProbLoading,
    winProbUpdating,
    loading,
    error,
    wsStatus,
    reload,
    refreshPredictions,
  } = useMatch(matchId);

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <LoadingState label={`Connecting to match "${matchId}"...`} />
      </div>
    );
  }

  if (error || !match) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6">
        <ErrorState
          title="Could not load match"
          message={error || `Match "${matchId}" was not found.`}
          onRetry={reload}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <ScoreHero match={match} balls={balls} wsStatus={wsStatus} />

      {/* Mobile tab bar */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 lg:hidden">
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-[#22C55E] text-[#080E1A]'
                  : 'bg-[#151F30] text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Desktop 12-column live broadcast layout; mobile switches cleanly by tab */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className={`space-y-6 lg:col-span-8 ${mobileTab === 'live' ? 'block' : 'hidden lg:block'}`}>
          <WinProbability
            winProbability={winProbability}
            history={winProbHistory}
            loading={winProbLoading}
            updating={winProbUpdating}
          />
          <PlayerTables match={match} />
          <OverChart overSummaries={match.overSummaries || []} />
          <CommentaryFeed balls={balls} />
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <div className={mobileTab === 'predict' ? 'block' : 'hidden lg:block'}>
            <PredictionPanel
              match={match}
              myPredictions={myPredictions}
              onSubmitted={refreshPredictions}
            />
          </div>

          <div className={mobileTab === 'ai' ? 'block' : 'hidden lg:block'}>
            <AskMatchPanel matchId={matchId} aiSummary={aiSummary} />
          </div>

          <div className={mobileTab === 'chat' ? 'block' : 'hidden lg:block'}>
            <FanChat matchId={matchId} messages={chatMessages} />
          </div>

          <div className={mobileTab === 'ranks' ? 'block' : 'hidden lg:block'}>
            <LeaderboardTable rows={leaderboard} compact />
          </div>
        </aside>
      </div>
    </div>
  );
}
