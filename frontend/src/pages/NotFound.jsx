import { Link } from 'react-router-dom';

export function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
      <div className="text-6xl font-extrabold text-[#22C55E] tabular-nums">404</div>
      <h1 className="text-xl font-bold text-[#F8FAFC]">Page not found</h1>
      <p className="text-sm text-[#94A3B8]">
        The page you requested doesn&apos;t exist. Head back to the live match centre.
      </p>
      <Link
        to="/match/demo"
        className="rounded-lg bg-[#22C55E] px-5 py-2.5 text-sm font-semibold text-[#080E1A] hover:bg-[#1ea850]"
      >
        Open Live Match
      </Link>
    </div>
  );
}
