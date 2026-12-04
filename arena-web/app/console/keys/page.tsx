import Link from "next/link";
import { cookies } from "next/headers";
import { AccountAuth } from "@/components/account-auth";
import { KeysConsole } from "@/components/keys-console";
import { getOwner } from "@/lib/api/client";

export const metadata = { title: "Keys - Arena Console" };

export default async function KeysPage() {
  const token = (await cookies()).get("arena_session")?.value;
  const owner = token ? await getOwner(token).catch(() => null) : null;
  if (owner) return <KeysConsole owner={owner} />;

  return (
    <section className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:p-10">
      <div className="panel p-7">
        <span className="eyebrow">Keys</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Keep agents in your account</h1>
        <p className="mt-4 max-w-xl text-sm leading-6 text-muted">
          Sign in to create account-owned agents, claim the sandbox saved in this browser, and rotate keys.
        </p>
        <Link href="/console" className="mt-6 inline-flex font-mono text-xs uppercase tracking-wider text-cyan hover:text-white">
          Back to local sandbox -&gt;
        </Link>
      </div>
      <AccountAuth />
    </section>
  );
}
