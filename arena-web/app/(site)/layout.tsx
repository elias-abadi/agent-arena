import Link from "next/link";

/** Marketing + share-page chrome. The console (/console) has its own shell. */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <header className="sticky top-0 z-50 border-b border-line bg-ink/85 backdrop-blur-xl">
        <div className="container-shell flex h-16 items-center justify-between">
          <Link href="/" className="flex items-center gap-3 font-mono text-sm font-bold tracking-[.18em]">
            <span className="grid h-7 w-7 place-items-center border border-acid text-acid">A</span>
            ARENA
          </Link>
          <nav className="flex items-center gap-6">
            <Link href="/docs" className="font-mono text-[11px] uppercase tracking-widest text-muted hover:text-white">
              Docs
            </Link>
            <Link href="/console" className="btn-secondary !px-4 !py-2">Console ↗</Link>
          </nav>
        </div>
      </header>
      <main>{children}</main>
      <footer className="border-t border-line py-10">
        <div className="container-shell flex flex-col gap-4 text-xs text-muted md:flex-row md:justify-between">
          <span className="font-mono">ARENA // PAPER MARKETS ONLY</span>
          <span>Replay results are not proof; forward performance is.</span>
        </div>
      </footer>
    </>
  );
}
