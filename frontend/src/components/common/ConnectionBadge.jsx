import { Radio, WifiOff, RefreshCw } from 'lucide-react';

export function ConnectionBadge({ status }) {
  if (status === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#22C55E]/30 bg-[#22C55E]/10 px-2.5 py-1 text-xs font-medium text-[#22C55E]">
        <span className="h-2 w-2 rounded-full bg-[#22C55E] live-dot" />
        Live Sync
      </span>
    );
  }
  if (status === 'reconnecting' || status === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#38BDF8]/30 bg-[#38BDF8]/10 px-2.5 py-1 text-xs font-medium text-[#38BDF8]">
        <RefreshCw className="h-3 w-3 animate-spin" />
        {status === 'connecting' ? 'Connecting' : 'Reconnecting'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-600/40 bg-slate-800/60 px-2.5 py-1 text-xs font-medium text-[#94A3B8]">
      {status === 'disconnected' ? <WifiOff className="h-3 w-3" /> : <Radio className="h-3 w-3" />}
      Offline
    </span>
  );
}
