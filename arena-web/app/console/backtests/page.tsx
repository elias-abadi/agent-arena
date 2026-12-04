import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BacktestStarter } from "@/components/backtest-starter";
import { RunCards } from "@/components/run-cards";
import { SandboxBacktests } from "@/components/sandbox-backtests";
import { SectionLabel } from "@/components/ui";
import { getOwner, getReplayLimits } from "@/lib/api/client";
import { loadConsoleRuns } from "@/lib/console-data";

export const metadata = { title: "Backtests - Arena Console" };

export default async function BacktestsPage() {
  const token = (await cookies()).get("arena_session")?.value;
  const [limits, owner] = await Promise.all([
    getReplayLimits(),
    token ? getOwner(token).catch(() => null) : Promise.resolve(null),
  ]);

  if (!owner) return <SandboxBacktests limits={limits} />;
  if (owner.agents[0]) redirect(`/console/agents/${owner.agents[0].agent_id}/backtests`);
  const runs = await loadConsoleRuns(owner, token!);

  return (
    <section className="space-y-8 p-6 lg:p-10">
      <div>
        <span className="eyebrow">Backtests</span>
        <h1 className="mt-2 text-3xl font-semibold tracking-[-.03em]">Replay your thesis</h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          Every run is private until you share its unguessable session link.
        </p>
      </div>
      <section>
        <SectionLabel>Run history</SectionLabel>
        <RunCards runs={runs} />
      </section>
      <div id="starter">
        <BacktestStarter limits={limits} />
      </div>
    </section>
  );
}
