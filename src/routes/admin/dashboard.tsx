import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "convex/react";

import { api } from "@/../convex/_generated/api";
import { ChartCardSkeleton } from "@/components/admin/dashboard/chart-card";
import { DashboardCharts } from "@/components/admin/dashboard/dashboard-charts";
import { formatCount, plural } from "@/components/admin/dashboard/format";
import { FunnelStrip } from "@/components/admin/funnel-strip";
import { GiftRegistry } from "@/components/admin/gift-registry";
import { TourLauncher } from "@/components/admin/guest-list-tour";
import { RecentSends } from "@/components/admin/recent-sends";
import { Skeleton } from "@/components/ui/skeleton";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/admin/dashboard")({
  head: () => ({
    meta: seo({
      title: "Dashboard",
      description: "Replies, headcount and invitations at a glance.",
      path: "/admin/dashboard",
      noPreview: true,
    }),
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const data = useQuery(api.admin.dashboard, {});
  const stats = useQuery(api.admin.listParties, {})?.stats;
  const funnel = useQuery(api.admin.funnel, {});

  return (
    <main className="flex flex-col">
      {/* A scrolling strip on a phone rather than a grid: five stats stacked two
          abreast push the charts below the fold. */}
      <section
        data-tour="stats"
        className="flex shrink-0 gap-7 overflow-x-auto border-b border-[#E4E4E7] px-4 py-4 sm:gap-10 sm:overflow-x-visible sm:px-6"
      >
        <Stat label="Parties" value={stats?.parties} hint="invited units" />
        <Stat
          label="Maximum guests"
          value={stats?.maximumGuests}
          hint={stats ? `seats across ${stats.parties} parties` : undefined}
        />
        <Stat
          label="Save-the-date sent"
          value={stats?.saveTheDateSent}
          hint={stats ? `of ${stats.parties} parties · ${stats.saveTheDateSentGuests} guests` : undefined}
        />
        <Stat label="Responded" value={stats?.responded} hint={stats ? `of ${stats.parties} parties` : undefined} />
        <Stat
          label="Declined early"
          value={stats?.declinedEarly}
          hint={stats ? `parties · ${stats.declinedEarlyGuests} guests` : undefined}
        />
      </section>

      <FunnelStrip funnel={funnel} />

      <div className="flex flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[15px] font-semibold">Dashboard</h1>
            <GiftRegistry />
            <TourLauncher section="dashboard" />
          </div>
          {data ? (
            <p className="text-[12px] text-muted-foreground" style={{ fontVariantNumeric: "tabular-nums" }}>
              {plural(data.parties, "party", "parties")} · {formatCount(data.replies)} replied
            </p>
          ) : null}
        </div>
        {data === undefined ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }, (_, index) => (
              <ChartCardSkeleton key={index} />
            ))}
          </div>
        ) : (
          <DashboardCharts data={data} />
        )}
        <RecentSends />
      </div>
    </main>
  );
}

/**
 * Every stat states its unit.
 *
 * The row counts parties in four places and guests in one, and read straight
 * across it silently switches unit at "Maximum guests" and back again, which
 * is exactly what made "is 337 parties or guests?" the first question anyone
 * asked of this screen.
 */
function Stat({ label, value, hint }: { label: string; value: number | undefined; hint?: string }) {
  return (
    // Fixed width while the strip scrolls, so "Save-the-date sent" stays on one
    // line instead of breaking into three and dragging the row's height with it.
    <div className="flex w-[128px] shrink-0 flex-col gap-0.5 sm:w-auto">
      <span className="text-[12px] whitespace-nowrap text-[#71717A]">{label}</span>
      {value === undefined ? (
        // Same box the number will occupy, so the row does not resettle when the
        // query lands. 26px type on a 26px line is a 26px tall glyph box.
        <Skeleton className="h-[26px] w-10" />
      ) : (
        <span
          className={`text-[26px] leading-none font-semibold ${value === 0 ? "text-[#A1A1AA]" : ""}`}
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {value}
        </span>
      )}
      <span className="flex min-h-4 items-center text-[11px] text-[#A1A1AA]">
        {value === undefined ? <Skeleton className="h-2.5 w-24" /> : (hint ?? "")}
      </span>
    </div>
  );
}
