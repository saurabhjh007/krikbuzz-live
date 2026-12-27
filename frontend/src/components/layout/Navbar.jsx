import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { Activity, LogOut, Menu, Shield, Trophy, User, X } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';

const navLinkClass = ({ isActive }) =>
  `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
    isActive
      ? 'bg-[#22C55E]/15 text-[#22C55E]'
      : 'text-[#94A3B8] hover:bg-[#151F30] hover:text-[#F8FAFC]'
  }`;

export function Navbar() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    setMenuOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-700/40 bg-[#080E1A]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 text-[#F8FAFC]">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#22C55E] font-extrabold text-[#080E1A]">
            KB
          </span>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 text-base font-bold tracking-tight">
              Krikbuzz <span className="text-[#22C55E]">Live</span>
            </div>
            <div className="hidden text-[11px] font-medium text-[#94A3B8] sm:block">
              AI Match Centre
            </div>
          </div>
        </Link>

        <nav className="hidden items-center gap-1 md:flex">
          <NavLink to="/match/demo" className={navLinkClass}>
            <Activity className="h-4 w-4" />
            Live Match
          </NavLink>
          <NavLink to="/leaderboard" className={navLinkClass}>
            <Trophy className="h-4 w-4" />
            Leaderboard
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin" className={navLinkClass}>
              <Shield className="h-4 w-4" />
              Admin
            </NavLink>
          )}
        </nav>

        <div className="hidden items-center gap-2 md:flex">
          {isAuthenticated ? (
            <>
              <NavLink to="/profile" className={navLinkClass}>
                <User className="h-4 w-4" />
                {user?.name?.split(' ')[0]}
              </NavLink>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/60 px-3 py-1.5 text-sm font-medium text-[#94A3B8] transition hover:border-slate-500 hover:text-[#F8FAFC]"
              >
                <LogOut className="h-4 w-4" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg px-3 py-2 text-sm font-medium text-[#94A3B8] transition hover:text-[#F8FAFC]"
              >
                Log in
              </Link>
              <Link
                to="/signup"
                className="rounded-lg bg-[#22C55E] px-4 py-2 text-sm font-semibold text-[#080E1A] transition hover:bg-[#1ea850]"
              >
                Sign up
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          aria-label="Toggle navigation menu"
          onClick={() => setMenuOpen((prev) => !prev)}
          className="rounded-lg p-2 text-[#94A3B8] hover:bg-[#151F30] hover:text-[#F8FAFC] md:hidden"
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {menuOpen && (
        <div className="border-t border-slate-800 bg-[#101827] px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            <NavLink to="/match/demo" onClick={() => setMenuOpen(false)} className={navLinkClass}>
              <Activity className="h-4 w-4" />
              Live Match
            </NavLink>
            <NavLink to="/leaderboard" onClick={() => setMenuOpen(false)} className={navLinkClass}>
              <Trophy className="h-4 w-4" />
              Leaderboard
            </NavLink>
            {isAdmin && (
              <NavLink to="/admin" onClick={() => setMenuOpen(false)} className={navLinkClass}>
                <Shield className="h-4 w-4" />
                Admin
              </NavLink>
            )}
            <div className="my-2 border-t border-slate-800" />
            {isAuthenticated ? (
              <>
                <NavLink to="/profile" onClick={() => setMenuOpen(false)} className={navLinkClass}>
                  <User className="h-4 w-4" />
                  {user?.name}
                </NavLink>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-400 hover:bg-[#151F30]"
                >
                  <LogOut className="h-4 w-4" />
                  Logout
                </button>
              </>
            ) : (
              <div className="flex gap-2 pt-1">
                <Link
                  to="/login"
                  onClick={() => setMenuOpen(false)}
                  className="flex-1 rounded-lg border border-slate-700 py-2 text-center text-sm font-medium text-[#F8FAFC]"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  onClick={() => setMenuOpen(false)}
                  className="flex-1 rounded-lg bg-[#22C55E] py-2 text-center text-sm font-semibold text-[#080E1A]"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
