import { Heading, Text } from "react-email";

import { BrandButton, siteUrl } from "./_components";
import { EmailLayout } from "./_layout";

interface RsvpAlertProps {
  title: string;
  displayName: string;
  events: { label: string; count: number }[];
  submittedAt: number;
}

export default function RsvpAlertEmail({ title, displayName, events, submittedAt }: RsvpAlertProps) {
  const when = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Beirut",
  }).format(submittedAt);
  return (
    <EmailLayout preview={title} footer="For the planning team. Open the guest list for the latest reply.">
      <Heading className="mt-0 mb-2 text-2xl font-bold text-gray-900">{displayName}</Heading>
      <Text className="my-1 text-base text-gray-900">{title}</Text>
      <Text className="mt-1 mb-6 text-sm text-gray-700">{when} Beirut time</Text>
      {events.map(({ label, count }) => (
        <Text key={label} className="my-2 text-base text-gray-700">
          {label} · <strong>{count}</strong>
        </Text>
      ))}
      <BrandButton href={`${siteUrl()}/admin?tab=replied`}>View replies</BrandButton>
    </EmailLayout>
  );
}
