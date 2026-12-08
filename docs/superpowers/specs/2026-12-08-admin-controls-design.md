# /admin guest list controls

Status: approved by Lucien, 8 December 2026. Mockup: Paper, page "Admin controls", the "Status tabs" artboard.

## Why

The guest list page has grown one button at a time. Above the table today there are five stats, the invitation funnel, a Table/Board switch, a search box, six dropdown filters, two preset chips, Clear, Export CSV, Import CSV and Add party. Select a party and a second bar adds Send email, Mark sent on WhatsApp, Invite to events, Change details, Clear selection and Delete. Then a "Recent sends" box. Lucien's words: "there's wayyyyyyyy too many CTAs and it is very unclear on what is what and how to properly use it."

The page has one main job in January 2027: get every party invited, then chase the ones who haven't replied. The controls should make that job obvious, and keep the rest one click away.

"Send email" is also wrong now. The composer sends by email or WhatsApp, so the button should say "Send invitation".

## Goals

- Someone new to the page (Tandem, the planners) can tell in a few seconds who still needs an invitation, who needs a nudge and who has replied, and do the next step from there.
- Each stage of the job is one tab with a count. Each tab with a next step has one primary button for it ("Send invitation to all 12", "Send reminder to all 18").
- The guest table shows what happened to each party's invitation, on either channel: "WhatsApp · Read 4 days ago", "Email · Opened yesterday", "Email · Bounced".
- Rarely used actions (import, export, board view, mark sent by hand, delete) stay, but out of sight until asked for.
- "Send email" becomes "Send invitation" everywhere it appears.
- Reminders go by WhatsApp as well as email, and nobody gets chased twice in a week by accident.

## Non-goals

- Changing the queue, the daily cap or how invitations are sent. The only sending changes are WhatsApp reminders and the 7-day rule (see "Reminders").
- Changing the dashboard's charts, the Board view's lanes, the party drawer, the timeline or the inbox.
- Moving filtering to the server. About 400 rows still load once and filter in the browser.

## Anti-goals (would make this a failure even if it works)

- A send that goes without the composer's confirm step. The tab's primary button opens the composer with the parties picked; it never sends on its own.
- A tab count that disagrees with the rows under it.
- An action someone used that can no longer be found. Every current action stays reachable in two clicks or fewer.
- A failed or bounced invitation that looks fine in the table.
- More controls on screen than today, in any state.

## Constraints

- shadcn (Base UI variant) and the admin pages' existing look. No new UI library.
- Filters stay in TanStack Table state, one owner, as today (`columnFilterValues` in `src/routes/admin/index.tsx`). The tab is a filter like the others, not a second copy of the rows.
- The URL search already holds `view`. The tab joins it, so a refresh or a shared link keeps the tab.
- Works on phones: the e2e suite runs on admin-desktop and admin-iphone.
- Open work touches the same files: #40 (invite bullets) and #42 (inbox) are not merged, and the invite cards branch edits `email-composer.tsx`. Build on main after those land, or merge main in often.
- Fictional names and fiction-range numbers only in tests, mocks and screenshots.
- No WhatsApp reminder can go until Meta approves its template, so the wording has to be agreed and submitted early.
- The guest password never goes in the repo, the template sample or a send row. It is filled in at send time from `GUEST_PASSWORD`, as the invitation does.

## Approaches

- **A. Tidy in place.** Keep one page, group the filters into a popover, put import/export in a menu, rename the button. Cheapest, but the page still doesn't say what to do next: the stages stay hidden in a "Last seen" dropdown and two preset chips.
- **B. Status tabs (picked).** One page. Tabs for each stage of the job with counts, a primary action per tab, filters in a popover, page actions in a ⋯ menu, a floating bar for the selection. The stages become the main way in, which is how the couple and Tandem think about the list.
- **C. Separate pages.** "Invite", "Chase" and "Guests" as their own routes. Clearest per page, but it splits one list across three URLs, each with its own filters, and moving a party between stages moves it between pages. Too much for a list of ~400.

## Decided by Lucien

- Approach B, status tabs (8 December 2026).
- "Send email" becomes "Send invitation".
- Separate pages or tabs were both fine with him; a simple redesign was fine too. He asked for the best design, not the smallest change.
- Reminders go by WhatsApp too, with a new Meta template (8 December 2026).
- A party reminded in the last 7 days is skipped, unless the composer's switch says to remind them anyway (8 December 2026).

## Design

### The page, top to bottom

```
Guest list   Dashboard   Messages                                  (admin nav, unchanged)

Guest list                                          ⋯    [+ Add party]
All 212 │ Not invited 12 │ Invited, no visit 40 │ Seen, no reply 18 │ Replied 142 │ ⚠ Needs attention 3
[Search name or surname]  [Filters (2) ▾]  Wave: 1 ✕  Whose: Laura ✕  Clear
18 parties saw their invitation but haven't replied.        [Send reminder to all 18]
┌───┬──────────────────┬───────┬─────────────┬───────────────────────────────┬──────────────┬───┐
│ ☐ │ Party            │ Seats │ Invited to  │ Invitation                    │ Last seen    │ ⋯ │
│ ☐ │ The Hartleys     │ 2     │ Wedding     │ WhatsApp · Read 4 days ago    │ 3 days ago   │ ⋯ │
│ ☐ │ Ana & Tom Reyes  │ 2     │ All three   │ Email · Opened yesterday      │ yesterday    │ ⋯ │
└───┴──────────────────┴───────┴─────────────┴───────────────────────────────┴──────────────┴───┘
Showing 18 of 212

          ┌──────────────────────────────────────────────────────────────────┐
          │ 3 selected │ Send reminder │ Events ▾ │ Edit ▾ │ ⋯ │ ✕ │          (only while rows are selected)
          └──────────────────────────────────────────────────────────────────┘
```

### Tabs

One tab per stage. Each party sits in exactly one of the first five. The table below is in rule order (first match wins); the tab row shows them in the sketch's order.

An invitation has **arrived** when `reachedThem` (`convex/campaigns.ts:76`) says so: any invite send not failed, cancelled, bounced or complained, including one marked sent by hand and one still queued. It is the composer's own rule, so a party a tab offers a reminder to is never skipped by the composer as "never reached them".

| Tab | Rule | Hint and primary action |
| --- | --- | --- |
| Replied | `hasReplied` (an RSVP on the site, or the sheet's early "No") | "142 parties replied." No action. |
| Not invited | not replied, no invitation arrived | "12 parties haven't had an invitation yet." **Send invitation to all 12** |
| Seen, no reply | not replied, an invitation arrived, `lastVisitAt` set | "18 parties saw their invitation but haven't replied." **Send reminder to all 18** |
| Invited, no visit | not replied, an invitation arrived, no visit | "40 parties got an invitation but haven't opened their link." **Send reminder to all 40** |
| All | every party | No hint, no action. |

My call: "Not invited" comes before "Seen". A guest can reach the site without an invitation (password plus name lookup records a visit, `enterAs` in `src/lib/functions/guest-gate.ts`), and that party still needs one.

**Needs attention** (rose, shown only when its count is above 0) overlaps "Not invited": not replied, no invitation arrived, and at least one invite bounced, was reported as spam or failed. Hint: "These invitations didn't arrive. Check the number or address, then send again." No primary action; fixing a number is per party.

My call: it clears itself once a resend arrives on either channel. A party whose email bounced but whose WhatsApp arrived is fine, so it is not in this tab; the Invitation cell's tooltip still names the bounce. Today's `emailBounced` flag never resets, so the tabs don't use it.

My calls:

- Tab counts follow the search and the filters, so the count always matches the rows the tab shows, and "Send … to all N" acts on exactly those N.
- The primary button opens the existing composer with the tab's rows already picked and the kind set (invitation or reminder). The composer still shows who it will skip and why, and still needs its own confirm.
- The tab lives in the URL search as `tab`, default `all`. It sets the table's stage filter, the same state the filters use.
- These tabs replace the "Last seen" dropdown, the two preset chips, and "Email bounced" in the Invited via dropdown.

### Filters popover

One "Filters" button opens a popover with the five dropdowns that remain: Wave, Whose, Link (Family, Friends), Invited to, Invited via (Email, WhatsApp, Not sent yet). The button shows how many are on ("Filters (2)"). Each active filter shows as a chip next to the search with ✕ to remove it. "Clear" clears the search and every filter, not the tab.

### Page menu (⋯) and Add party

Next to the title: a ⋯ menu with Import CSV, Export CSV and "Board view" ("Table view" while on the board), and the one standing primary button, "+ Add party". Export keeps exporting the rows on screen, as today.

### Selection bar

Replaces the inline bulk bar. It floats at the bottom of the screen while one or more rows are selected, dark, and holds:

- "N selected"
- **Send invitation**, or **Send reminder** on the two reminder tabs. Opens the composer for the selection; the composer can still switch kind and channel.
- Events ▾: today's "Invite to events" menu, unchanged.
- Edit ▾: today's "Change details" menu, unchanged.
- ⋯: Mark sent on WhatsApp, Undo marked sent, Delete (still behind its confirm dialog).
- ✕: clears the selection.

The bar keeps today's behaviour: chunked updates through `runBulkChunks`, disabled while busy.

### The Invitation column

Replaces "Invited via". Every other column stays as it is today (My call: the sketch and the Paper mockup leave some out to fit the page). It shows the invitation that got furthest, with its channel, how far it got and when; when none arrived, the latest attempt:

| Case | Shows |
| --- | --- |
| Never invited | "Not sent" (muted) |
| WhatsApp queued for a later slot | "WhatsApp · Queued" |
| WhatsApp sent, delivered, read | "WhatsApp · Sent 2 days ago", "… · Delivered …", "… · Read 4 days ago" |
| WhatsApp failed | "WhatsApp · Failed" (rose), reason in the tooltip |
| Marked sent by hand | "WhatsApp · Marked sent" |
| Email sent, opened, clicked | "Email · Sent …", "Email · Opened yesterday", "Email · Clicked …" |
| Email bounced | "Email · Bounced" (rose) |

My calls:

- When a party got both, the cell shows the one that got further (read or opened beats delivered beats sent), with "+ Email" or "+ WhatsApp" after it and both in the tooltip. When one failed and the other arrived, the cell shows the one that arrived and the tooltip names the failure.
- A second, muted line shows the latest reminder, with its channel: "Reminder on WhatsApp 3 days ago". The composer skips a party reminded in the last 7 days; this line shows who was chased and when.

To feed it, `listParties` (`convex/admin.ts`) adds one field per row, built in `engagementOf` from the invite sends it already loads:

```ts
latestInvite?: {
  channel: "email" | "whatsapp";
  status: Doc<"sends">["status"];
  at: number;              // sentAt, or readAt/deliveredAt when later
  opened?: boolean;        // email: openCount > 0
  clicked?: boolean;       // email: clickCount > 0
  handMarked?: boolean;
  error?: string;          // failed rows only
  otherChannel?: "email" | "whatsapp";
  otherFailed?: boolean;   // the other channel bounced or failed
}
latestReminder?: { channel: "email" | "whatsapp"; at: number }; // newest reminder that arrived
```

`partyRow`'s validator and the `TrackedParty` type in `src/lib/party-filters.ts` grow the same fields. "Invited via" filtering keeps using `invitedVia`.

### What moves to the dashboard

The five stats and the funnel strip move to the top of /admin/dashboard. On /admin the tab counts take their place. "Recent sends" moves there too, with one exception: while a run is still going (rows queued for a later slot), its one line stays above the table on /admin, so a run that spans days is visible where it was started.

### Renames

- Selection bar: "Send email" becomes "Send invitation" (or "Send reminder", above).
- Composer title: by kind, not channel. "Send invitation to 3 parties" or "Send reminder to 3 parties". The channel stays in the toggle inside.

### Reminders

Today a WhatsApp run is always an invitation. The composer forces the kind (`const kind = whatsApp ? "invite" : emailKind`, `src/components/admin/email-composer.tsx:165`), and the send path checks invitation rules whatever the run is (`skipReasonFor("invite", …)` in `dispatchWhatsApp`, `convex/campaigns.ts:529`).

**WhatsApp reminders.**

- Template: one new Meta template, named by a new env var `WHATSAPP_REMINDER_TEMPLATE`, in the same language as the invitation. Body params `display_name`, `password` and `reply_by`, and a URL button to the party's link, as the invitation has. My call: one template for everyone, with no header image and no list of events. The invitation needs one template per mix of events; a reminder doesn't repeat the events, so one approval covers every party.
- Wording is Lucien's to write and submit in Meta. A starting draft (the sample uses the fake password from the invitation's sample):

  > Hi {{display_name}}, a gentle nudge from Laura & Lucien. We'd love to know if you can make it. Please reply by {{reply_by}}. The password for the site is {{password}}.

- Send: `sendTemplate` (`convex/whatsapp/send.ts`) picks the template by the send's kind. Invitations keep `${WHATSAPP_INVITE_TEMPLATE}_${eventsKey}` and the header image; reminders use `WHATSAPP_REMINDER_TEMPLATE` as is, with no header. A missing reminder template is handled the way a missing invitation template is today.
- Composer: the kind picker works on WhatsApp too. The WhatsApp preview shows the reminder text when the kind is reminder.
- Skip rules for a WhatsApp reminder, in order: replied, declined early, no events, not invited (no invitation arrived on either channel, the email rule today), reminded recently (below), then per number: no phone, US number, not on WhatsApp. The per-number "already has this invitation" check stays for invitations only.
- The run checks again at send time with its own kind, so `dispatchWhatsApp` takes the kind instead of the fixed "invite".

**Reminded recently.**

- New skip reason `remindedRecently`, for reminders on both channels. A party is skipped when a reminder to them, on either channel, arrived (`reachedThem`, so a queued one counts) in the last 7 days, timed by `sentAt`, or creation time while still queued. Composer label: "Reminded in the last 7 days".
- My call: it spans both channels. Remind the 18 in "Seen, no reply" by email: 10 go, 8 skip for no email. Run the same 18 on WhatsApp: the 10 just emailed skip as reminded recently, and the 8 get WhatsApp. Each party is chased once.
- The include-anyway switch the composer shows today for invitations already sent also shows for reminders when anyone is skipped this way: "Also remind the 4 reminded in the last 7 days". My call: it sets the run's existing `includeAlreadySent`, so nothing new is stored.
- Checked when the run starts and again at send time, like every other rule.

### How statuses update (already true, now visible)

Nothing new is needed on the server for this. It already records:

- WhatsApp: Meta's status webhook sets sent, delivered and read on the send row (`applyWhatsAppStatus` in `convex/sends.ts`). Read shows when WhatsApp reports it; a guest who turned off read receipts may stay at Delivered.
- Email: Resend's webhook sets delivered, bounced and complained, and counts opens and clicks.
- Visits: opening the RSVP link records a visit (with the send it came from), which moves the party to "Seen, no reply" and updates Last seen.
- RSVP: replying sets `respondedAt`, which moves the party to Replied.

The gap today is that only the timeline and Recent sends show WhatsApp delivered and read. The Invitation column fixes that.

Fix the stale comment at `convex/rsvp.ts:494` that says WhatsApp has no read signal.

### Tests

Update the tests that pin today's labels and layout: `bulk-actions-bar.test.tsx`, `guest-list-table.test.tsx`, `email-composer.test.tsx`, `funnel-strip.test.tsx` (it moves), `src/lib/schemas/admin-search.test.ts` (new `tab`), and `e2e/admin/whatsapp-invites.spec.ts` ("Send email"). Add:

- unit: the tab rules (each party in exactly one of the five; a visit with no invitation lands in Not invited; Needs attention clears once a resend arrives), counts follow filters, `latestInvite` for each case in the table above, `latestReminder`;
- unit, reminders: `skipReasonFor` on WhatsApp for a reminder (not invited, reminded recently, an earlier hand-marked invitation counts as invited); `numberSkipReason` never says "already sent" for a reminder; reminded recently across channels (an email reminder 3 days ago skips a WhatsApp reminder; 8 days ago doesn't; a bounced one doesn't count); the include switch lets them through;
- `send.test.ts`: a reminder uses `WHATSAPP_REMINDER_TEMPLATE` with no header and no events suffix; an invitation is unchanged;
- composer: Reminder can be picked on WhatsApp and shows the reminder preview; the include switch shows for reminders when someone was reminded in the last 7 days;
- e2e on admin-desktop and admin-iphone: pick a tab, press its primary button, the composer opens with the same count; select rows, the floating bar's Send opens the composer; ⋯ menu reaches Import, Export, Board view and Delete.

## Delivery

My call: two PRs, reminders first.

1. WhatsApp reminders and the 7-day rule. Small, server-heavy, and it unblocks the Meta approval: once the template wording is agreed, Lucien submits it and approval runs while PR 2 is built.
2. The controls redesign: tabs, Invitation column, filters popover, page menu, selection bar, renames, funnel to the dashboard.

Both branch off main after #40 and #42 merge, since all three touch the composer and the admin page.

## Left to the builder

- Tabs component: shadcn Tabs with the table as the one panel, or a link-style nav, whichever reads right to a screen reader.
- On phones: the tab row scrolls sideways; the selection bar spans the width; the filters popover may become a sheet.
- Exact hint wording, empty states per tab ("Everyone's replied 🎉" is fine), and the column's relative times (reuse the timeline's formatter).
- Whether the Board view keeps the tabs above it or hides them.

## Open questions

None. Both earlier ones were answered on 8 December 2026 (see "Decided by Lucien").
