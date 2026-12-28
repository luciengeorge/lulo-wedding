import type { ReactNode } from "react";

import type { AdminTab } from "@/lib/schemas/admin-search";

import { reviewLabel } from "@/lib/party-labels";

export type TourSection = AdminTab | "dashboard" | "messages" | "conversation";
export type TourName = TourSection | "full";

export const SECTION_NAMES: Record<TourSection, string> = {
  all: "Everyone",
  needInviting: "Need inviting",
  waiting: "Waiting for a reply",
  problems: "Problems",
  replied: "Replied",
  dashboard: "Dashboard",
  messages: "Messages",
  conversation: "WhatsApp replies",
};

export type TourStep = {
  section: TourSection;
  target: string;
  title: string;
  body: ReactNode | ((count?: number) => ReactNode);
  empty?: ReactNode;
  emptyTarget?: string;
};

const welcome: TourStep = {
  section: "all",
  target: "navigation",
  title: "Welcome to your guest list",
  body: (
    <>
      We’ll walk through inviting guests, following up and counting replies. The tour switches tabs for you. It won’t
      send messages or change any guest details.
    </>
  ),
};

const add: TourStep = {
  section: "all",
  target: "add",
  title: "Start with one invitation",
  body: (
    <>
      A party is one person, a couple or a family sharing an invitation. Choose <strong>Add party</strong> to enter
      their details and events. Already have a spreadsheet? Choose <strong>Import CSV</strong> in the three-dot menu.
    </>
  ),
};

const search: TourStep = {
  section: "all",
  target: "search",
  title: "Find the right guests",
  body: (
    <>
      Search by name or use <strong>Filters</strong> to narrow the list by event, wave or side of the family. The
      numbers on the tabs change to match.
    </>
  ),
};

const invite: TourStep = {
  section: "needInviting",
  target: "tab-needInviting",
  title: "Who still needs an invitation?",
  body: (
    <>
      This tab groups the parties you still need to invite. Check their events and contact details first. We’ll use
      WhatsApp when we have a number, otherwise email.
    </>
  ),
};

const one: TourStep = {
  section: "needInviting",
  target: "action",
  title: "Invite one party",
  body: (
    <>
      Choose <strong>{reviewLabel("invite")}</strong> to preview the message for one party. Nothing goes out yet. If it
      says <strong>Add a phone or email</strong>, save a way to reach them first.
    </>
  ),
  empty: (
    <>
      No parties match this tab right now. When one appears, the button beside their name lets you add contact details
      or review their invitation.
    </>
  ),
};

const batch: TourStep = {
  section: "needInviting",
  target: "review-invite",
  title: "Invite everyone in this list",
  body: (count) => (
    <>
      <strong>{count ? `${reviewLabel("invite", count)} for ${count}` : "This review"}</strong> includes every party
      matching your filters. Check recipients, skipped parties and previews, then hold the send button for two seconds
      to confirm.
    </>
  ),
  empty: (
    <>
      When there are parties to invite, <strong>Review invitations</strong> shows the count. Check recipients and
      previews, then hold the send button for two seconds to confirm.
    </>
  ),
};

const select: TourStep = {
  section: "needInviting",
  target: "select",
  title: "Choose just a few parties",
  body: (
    <>
      Tick the boxes beside their names, then use the <strong>bar at the bottom</strong>. Check its count first. A party
      stays selected even if a filter hides it.
    </>
  ),
  empty: (
    <>
      To invite a smaller group, tick individual parties when they appear. Use the bar at the bottom to review just your
      selection.
    </>
  ),
};

const delivery: TourStep = {
  section: "waiting",
  target: "progress",
  title: "Follow an invitation",
  body: (
    <>
      These parties haven’t answered yet. The four dots update automatically from <strong>Sent</strong> to{" "}
      <strong>Arrived</strong>, <strong>Seen</strong> and <strong>Replied</strong>. Seeing an invitation doesn’t count
      as an RSVP.
    </>
  ),
  empty: (
    <>
      No parties here are waiting on a reply. After you send an invitation, four dots track whether it arrived, was seen
      and got a reply.
    </>
  ),
};

const remind: TourStep = {
  section: "waiting",
  target: "review-reminder",
  title: "Send a gentle reminder",
  body: (count) => (
    <>
      <strong>{count ? `${reviewLabel("reminder", count)} for ${count}` : "This review"}</strong> covers the filtered
      list. Tick individual parties to use the bottom bar instead. Anyone reminded in the last <strong>7 days</strong>{" "}
      is skipped by default.
    </>
  ),
  empty: (
    <>
      When replies are outstanding, <strong>Review reminders</strong> opens the follow-up list. We skip anyone reminded
      in the last 7 days by default.
    </>
  ),
};

const problems: TourStep = {
  section: "problems",
  target: "tab-problems",
  title: "Spot invitations that failed",
  body: (
    <>
      Check <strong>Problems</strong> for invitations that didn’t get through. A red cross shows where delivery failed.
      An empty list means there’s nothing here to fix.
    </>
  ),
};

const fix: TourStep = {
  section: "problems",
  target: "action",
  title: "Help the invitation reach them",
  body: (
    <>
      Follow the button beside the party. Correct a bounced email and try again, or choose{" "}
      <strong>Try email instead</strong> if WhatsApp failed. Check the recipient before resending.
    </>
  ),
  empty: (
    <>
      No failed invitations match this view. If one appears, its button will help you correct the contact details or try
      another way to reach the guest.
    </>
  ),
};

const replies: TourStep = {
  section: "replied",
  target: "status",
  title: "Read a party’s answer",
  body: (
    <>
      <strong>Replied</strong> includes yes and no. “2 coming, 1 not yet said” means one seat in that party is still
      undecided. The Dashboard adds up the answers by event.
    </>
  ),
  empty: (
    <>
      Replies will appear here automatically. This tab includes both acceptances and declines. The Dashboard shows how
      many people are coming to each event.
    </>
  ),
};

const funnel: TourStep = {
  section: "dashboard",
  target: "funnel",
  title: "See how invitations are going",
  body: (
    <>
      These numbers count <strong>parties</strong>. Compare how many were invited, visited the site and replied. When{" "}
      <strong>Invited</strong> is underlined, open it for the email and WhatsApp breakdown.
    </>
  ),
};

const seats: TourStep = {
  section: "dashboard",
  target: "seats",
  title: "Count people for each event",
  body: (
    <>
      Use <strong>Seats per event</strong> for headcounts. Add the guests coming and their confirmed plus-ones. Keep “No
      answer yet” separate when planning numbers.
    </>
  ),
};

const inbox: TourStep = {
  section: "messages",
  target: "inbox",
  title: "Read and reply on WhatsApp",
  body: (
    <>
      A dot marks a new message. Opening a conversation marks it seen. Use <strong>Write a reply</strong> within 24
      hours of the guest’s last message. The tour leaves conversations unopened.
    </>
  ),
};

const key: TourStep = {
  section: "all",
  target: "colours",
  title: "Understand the colours",
  body: (
    <>
      Open the colour key for examples. Green means a party has replied, amber means you’re waiting and red means
      something needs attention.
    </>
  ),
};

export const TOURS: Record<TourName, TourStep[]> = {
  full: [
    welcome,
    add,
    search,
    invite,
    one,
    batch,
    select,
    delivery,
    remind,
    problems,
    fix,
    replies,
    funnel,
    seats,
    inbox,
  ],
  all: [add, search, key],
  needInviting: [
    invite,
    one,
    batch,
    select,
    {
      section: "needInviting",
      target: "review-invite",
      title: "Check before you send",
      body: (
        <>
          In the review, check which parties will get WhatsApp or email. Release the send button early to cancel, or
          choose <strong>Can’t hold? Open confirmation</strong> for a separate confirmation.
        </>
      ),
      empty: (
        <>
          When you have parties to invite, check the WhatsApp and email lists before sending. If holding the button is
          difficult, choose <strong>Can’t hold? Open confirmation</strong>.
        </>
      ),
    },
  ],
  waiting: [
    delivery,
    remind,
    {
      section: "waiting",
      target: "action",
      title: "Follow up with one party",
      body: (
        <>
          Choose <strong>{reviewLabel("reminder")}</strong> beside their name. If you see a date instead, wait until
          then before reminding them again.
        </>
      ),
      empty: <>Once you have a party here, check the button beside their name to see when you can remind them again.</>,
    },
  ],
  problems: [problems, fix],
  replied: [
    replies,
    {
      section: "replied",
      target: "search",
      title: "Check an individual reply",
      body: (
        <>
          Search for the family name. “Said no on the sheet” means the decline was recorded before the online RSVP. For
          totals across all parties, open <strong>Dashboard</strong>.
        </>
      ),
    },
  ],
  dashboard: [
    {
      section: "dashboard",
      target: "stats",
      title: "Parties and guests",
      body: (
        <>
          A family sharing one invitation counts as one party. <strong>Maximum guests</strong> counts the seats
          available to all parties, even those who haven’t answered.
        </>
      ),
    },
    funnel,
    seats,
  ],
  messages: [
    inbox,
    {
      section: "messages",
      target: "thread",
      emptyTarget: "inbox",
      title: "Open a conversation",
      body: (
        <>
          Select a name to read the thread. Check the phone number before replying. If the reply window has closed, wait
          for the guest to write again.
        </>
      ),
      empty: (
        <>
          There are no conversations yet. When someone writes, open their name to read the thread and check the number
          before replying.
        </>
      ),
    },
  ],
  conversation: [
    {
      section: "conversation",
      target: "contact",
      title: "Check who you’re replying to",
      body: (
        <>
          This conversation belongs to a phone number. Check the name and number here, especially when several guests
          share a phone.
        </>
      ),
    },
    {
      section: "conversation",
      target: "reply",
      title: "When you can reply on WhatsApp",
      emptyTarget: "reply-unavailable",
      empty: (
        <>
          Wait for the guest to message you. The reply box will appear here, and you’ll have 24 hours from their latest
          message to reply.
        </>
      ),
      body: (
        <>
          You can reply for 24 hours after their last message. Type your reply and choose <strong>Send</strong>. On a
          computer, Enter also sends. Use Shift + Enter for a new line.
        </>
      ),
    },
  ],
};
