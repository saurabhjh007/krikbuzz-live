import { Loader2 } from 'lucide-react';

export function LoadingState({ label = 'Loading live match data...' }) {
  return (
    <div className="surface-card flex flex-col items-center justify-center gap-3 py-16 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-[#22C55E]" />
      <p className="text-sm text-[#94A3B8]">{label}</p>
    </div>
  );
}
