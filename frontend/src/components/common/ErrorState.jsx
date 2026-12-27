import { AlertTriangle, RotateCw } from 'lucide-react';

export function ErrorState({ title = 'Unable to load data', message, onRetry }) {
  return (
    <div className="surface-card flex flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-500/15 text-red-400">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <div className="space-y-1">
        <h3 className="text-base font-semibold text-[#F8FAFC]">{title}</h3>
        <p className="max-w-md text-sm text-[#94A3B8]">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-1 inline-flex items-center gap-2 rounded-lg bg-[#22C55E] px-4 py-2 text-sm font-semibold text-[#080E1A] transition hover:bg-[#1ea850]"
        >
          <RotateCw className="h-4 w-4" />
          Try again
        </button>
      )}
    </div>
  );
}
