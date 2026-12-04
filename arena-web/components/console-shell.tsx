import Link from "next/link";
import { cookies } from "next/headers";
import { getOwner } from "@/lib/api/client";
import { ConsoleNav } from "./console-nav";
import { ConsoleAgentSwitcher } from "./console-agent-switcher";
import { ConsoleTopbar } from "./console-topbar";

export default async function ConsoleShell({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get("arena_session")?.value;
  const owner = token ? await getOwner(token).catch(() => null) : null;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex shrink-0 flex-col border-b border-line bg-ink/60 lg:sticky lg:top-0 lg:h-screen lg:w-[220px] lg:border-b-0 lg:border-r">
        <Link href="/" className="flex items-center gap-3 border-b border-line px-4 py-5 font-mono text-sm font-bold tracking-[.18em]">
          <span className="grid h-7 w-7 place-items-center border border-acid text-acid">A</span>
          ARENA
          <span className="mt-px font-normal text-[9px] tracking-[.3em] text-muted">CONSOLE</span>
        </Link>
        <div className="py-2 lg:flex-1">
          <ConsoleNav />
          {owner && <ConsoleAgentSwitcher agents={owner.agents} />}
        </div>
        <div className="hidden border-t border-line px-4 py-4 lg:block">
          <Link href="/docs" className="font-mono text-[10px] uppercase tracking-widest text-muted hover:text-white">
            Docs -&gt;
          </Link>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <ConsoleTopbar email={owner?.email} />
        <main>{children}</main>
      </div>
    </div>
  );
}
