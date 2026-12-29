import { Button, Heading, Section, Text } from "react-email";

import { siteUrl } from "./_components";
import { EmailLayout } from "./_layout";

interface Overview {
  total: number;
  replied: number;
  declined: number;
  waiting: number;
  problems: number;
  needInviting: number;
}

interface RsvpAlertProps {
  title: string;
  displayName: string;
  // Alerts queued before the change only have a count.
  events: { label: string; names?: string[]; count?: number }[];
  submittedAt: number;
  overview?: Overview;
}

const ink = "#9B0D17";
const rule = "1px solid #E0CDB2";
const labelStyle = { color: ink, fontFamily: "Arial, sans-serif", fontSize: 12, letterSpacing: "0.12em" };

function GuestList({ counts }: { counts: Overview }) {
  const { total, replied, declined, waiting, problems, needInviting } = counts;
  const rows = [
    ["Attending", replied - declined],
    ["Declined", declined],
    ["Waiting for a reply", waiting],
    ["Delivery problems", problems],
    ["Still to invite", needInviting],
  ] as const;
  return (
    <Section style={{ borderTop: rule }}>
      <Text className="mt-6 mb-1" style={labelStyle}>
        GUEST LIST
      </Text>
      <Text className="mt-0 mb-4 text-xl" style={{ color: "#3F3127" }}>
        {replied} of {total} {total === 1 ? "party" : "parties"} replied
      </Text>
      <table
        role="presentation"
        width="100%"
        cellPadding="0"
        cellSpacing="0"
        style={{ color: "#3F3127", fontSize: 15 }}
      >
        <tbody>
          {rows.map(([label, count]) => (
            <tr key={label}>
              <td style={{ padding: "4px 0" }}>{label}</td>
              <td align="right">
                <Text className="m-0 font-bold" style={{ fontSize: 15 }}>
                  {count}
                </Text>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

export default function RsvpAlertEmail({ title, displayName, events, submittedAt, overview }: RsvpAlertProps) {
  const when = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Beirut",
  }).format(submittedAt);
  return (
    <EmailLayout preview={title} footer="For the planning team. Open the guest list for the latest replies.">
      <Section style={{ textAlign: "center" }}>
        <Text className="m-0 uppercase" style={labelStyle}>
          {title}
        </Text>
        <Heading className="my-2 text-3xl font-normal" style={{ color: "#3F3127", overflowWrap: "anywhere" }}>
          {displayName}
        </Heading>
        <Text className="mt-0 mb-6 text-sm" style={{ color: "#6F5E50" }}>
          {when} Beirut time
        </Text>
      </Section>
      {events.map(({ label, names, count }) => (
        <Section key={label} style={{ borderTop: rule }}>
          <Text className="mt-4 mb-1 text-lg" style={{ color: ink }}>
            {label} · <strong>{names?.length ?? count}</strong>
          </Text>
          <Text className="mt-0 mb-4 text-base" style={{ color: "#3F3127", overflowWrap: "anywhere" }}>
            {names ? names.join(", ") || "No one attending" : null}
          </Text>
        </Section>
      ))}
      {overview && overview.total > 0 ? <GuestList counts={overview} /> : null}
      <Section className="mt-7" style={{ textAlign: "center" }}>
        <Button
          href={`${siteUrl()}/admin?tab=replied`}
          style={{
            backgroundColor: ink,
            color: "#F9F1E5",
            borderRadius: 3,
            padding: "13px 26px",
            fontSize: 15,
            letterSpacing: "0.04em",
          }}
        >
          View replies
        </Button>
      </Section>
    </EmailLayout>
  );
}
