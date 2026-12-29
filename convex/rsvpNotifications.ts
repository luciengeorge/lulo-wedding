import z from "zod";

import type { ReplyGuest } from "../src/lib/rsvp-rules";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";

import { effectiveInvite, partyInvitedTo, RSVP_EVENTS } from "../src/lib/rsvp-rules";
import { internal } from "./_generated/api";

type Reply = {
  first: boolean;
  receipt: boolean;
  submittedAt: number;
  existing: Doc<"guests">[];
  attending: ReplyGuest[];
};

export async function scheduleReplyNotifications(
  ctx: MutationCtx,
  party: Doc<"parties">,
  { first, receipt, submittedAt, existing, attending }: Reply,
) {
  const partyId = party._id;
  if (receipt) await ctx.scheduler.runAfter(0, internal.rsvp.sendConfirmation, { partyId });
  await ctx.scheduler.runAfter(0, internal.slack.notifyReply, { partyId, first });

  const to = process.env.RSVP_INBOX_EMAIL?.trim();
  if (!to || !z.email().safeParse(to).success) return;

  // Keep the names with this submission, even if the party edits its reply before delivery.
  const invited = partyInvitedTo(party, existing);
  const events = RSVP_EVENTS.filter(({ key }) => invited[key]).map(({ key, label }) => ({
    label,
    names: attending
      .filter((guest) => effectiveInvite(party, guest)[key] && guest.attending[key])
      .map((guest) => `${guest.firstName.trim()} ${guest.lastName.trim()}`.trim()),
  }));
  const outcome = attending.length ? `${attending.length} attending` : "Declined";
  const subject = `${first ? "New RSVP" : "Updated RSVP"} · ${outcome}`;
  await ctx.scheduler.runAfter(0, internal.email.send.sendEmail, {
    to,
    subject,
    template: "rsvpAlert",
    props: { title: subject, displayName: party.displayName, events, submittedAt },
  });
}
