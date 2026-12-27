import { Navbar } from './Navbar';

export function AppShell({ children }) {
  return (
    <div className="flex min-h-screen flex-col bg-[#080E1A] text-[#F8FAFC]">
      <Navbar />
      <main className="flex-1">{children}</main>
      <footer className="border-t border-slate-800/80 bg-[#080E1A] py-6">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 text-xs text-[#94A3B8] sm:flex-row sm:px-6">
          <span>Krikbuzz Live — India AI Open Full Stack Developer Challenge</span>
          <span>Native WebSockets · MongoDB Atlas · Google Gemini AI</span>
        </div>
      </footer>
    </div>
  );
}
