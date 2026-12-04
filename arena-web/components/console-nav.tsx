"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = [
  { label: "Overview", href: "/console", exact: true },
  { label: "Markets", href: "/console/markets" },
  { label: "Agents", href: "/console/agents" },
  { label: "Backtests", href: "/console/backtests" },
  { label: "Keys", href: "/console/keys" },
];

export function ConsoleNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Console" className="flex gap-1 overflow-x-auto lg:flex-col lg:gap-0.5">
      {SECTIONS.map(({ label, href, exact }) => {
        const active = exact ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={label}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`whitespace-nowrap border-l-2 px-4 py-2.5 font-mono text-[11px] uppercase tracking-[.14em] transition-colors ${
              active
                ? "border-acid bg-white/[.04] text-acid"
                : "border-transparent text-muted hover:bg-white/[.02] hover:text-white"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
