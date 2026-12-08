import { useQuery } from "convex/react";

import { api } from "@/../convex/_generated/api";
import { cn } from "@/lib/utils";

import { partyCount, progressText, skippedLines, StopButton } from "./email-composer";
import { RelativeTime } from "./relative-time";
import { numberCount } from "./whatsapp-composer";

const KIND_LABEL = { invite: "Invitation", reminder: "Reminder" } as const;
/** Enough to see the run in progress and the one before. Older runs live on each party's timeline. */
const SHOWN = 3;

/**
 * The latest runs on the dashboard. On the guest list, `running` keeps only a
 * run still going, so one that spans days stays in sight where it was started.
 */
export function RecentSends({ running = false }: { running?: boolean }) {
  const campaigns = useQuery(api.admin.campaigns, {});
  const shown = running
    ? (campaigns ?? []).filter((campaign) => campaign.status === "sending")
    : (campaigns ?? []).slice(0, SHOWN);
  if (shown.length === 0) return null;

  return (
    <section
      aria-label={running ? "Sending now" : "Recent sends"}
      className="flex flex-col gap-1.5 rounded-[9px] border border-[#E4E4E7] px-3 py-2 text-[12.5px]"
    >
      <h2 className="text-[12px] text-[#71717A]">{running ? "Sending now" : "Recent sends"}</h2>
      <ul className="flex flex-col gap-1.5">
        {shown.map((campaign) => (
          <li
            key={campaign.campaignId}
            className="flex flex-wrap items-center gap-x-3 gap-y-1"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            <span className="font-medium">
              {KIND_LABEL[campaign.kind]}{" "}
              {campaign.channel === "whatsapp"
                ? `on WhatsApp to ${numberCount(campaign.total)}`
                : `to ${partyCount(campaign.total)}`}
            </span>
            <RelativeTime at={campaign.createdAt} className="text-[#71717A]" />
            <span
              className={cn(
                campaign.failed > 0 ? "text-[#9F1239]" : "text-[#52525B]",
                campaign.skipped.length > 0 && "underline decoration-dotted underline-offset-4",
              )}
              title={campaign.skipped.length > 0 ? skippedLines(campaign).join("\n") : undefined}
            >
              {progressText(campaign)}
            </span>
            {campaign.status === "sending" ? (
              <StopButton campaignId={campaign.campaignId} channel={campaign.channel} className="h-7" />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
