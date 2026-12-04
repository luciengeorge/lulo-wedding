import { Heading, Text } from "react-email";

import { BrandButton } from "./_components";
import { EmailLayout } from "./_layout";

interface WhatsAppAlertEmailProps {
  title: string;
  body: string;
  actionLabel?: string;
  actionUrl?: string;
}

/** A note to the couple about WhatsApp: a run the app stopped, or a guest's message. */
export default function WhatsAppAlertEmail({ title, body, actionLabel, actionUrl }: WhatsAppAlertEmailProps) {
  return (
    <EmailLayout preview={title}>
      <Heading className="mt-0 mb-4 text-2xl font-bold text-gray-900">{title}</Heading>
      <Text className="text-base leading-6 text-gray-700">{body}</Text>
      {actionLabel && actionUrl ? <BrandButton href={actionUrl}>{actionLabel}</BrandButton> : null}
    </EmailLayout>
  );
}
