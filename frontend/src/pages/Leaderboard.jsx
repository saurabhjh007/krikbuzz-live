import { useEffect, useState } from 'react';
import { ErrorState } from '../components/common/ErrorState';
import { LoadingState } from '../components/common/LoadingState';
import { LeaderboardTable } from '../components/leaderboard/LeaderboardTable';
import { getApiErrorMessage } from '../services/api';
import { fetchLeaderboard } from '../services/matchService';

export function Leaderboard() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchLeaderboard('demo');
      setRows(data);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load leaderboard.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    fetchLeaderboard('demo')
      .then((data) => {
        if (active) {
          setRows(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(getApiErrorMessage(err, 'Unable to load leaderboard.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold text-[#F8FAFC] sm:text-3xl">Global Leaderboard</h1>
        <p className="text-sm text-[#94A3B8]">
          Ranked by over prediction points for the live <code className="text-[#38BDF8]">demo</code> match
          (Exact: 10 pts · Adjacent: 3 pts).
        </p>
      </div>

      {loading ? (
        <LoadingState label="Loading rankings..." />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <LeaderboardTable rows={rows} />
      )}
    </div>
  );
}
