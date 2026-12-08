# Admin controls and WhatsApp reminders: build plan

Design: `docs/superpowers/specs/2026-12-08-admin-controls-design.md` (approved 8 December 2026). This plan says in what order to build it and how each step is checked. Where it makes a call the design left open, it says so.

## Shape

Two PRs, not stacked. Both branch off main once #40 and #42 have merged, since all three touch the composer, `convex/whatsapp/send.ts` and the admin page. Line numbers below are from main before #40; find code by the function name.

1. **WhatsApp reminders and the 7-day rule**: server-heavy and small. It goes first so Lucien can submit the reminder template to Meta while PR 2 is built.
2. **Controls redesign**: tabs, Invitation column, filters popover, page menu, selection bar, renames, funnel to the dashboard.

Every PR: `pnpm test`, `pnpm typecheck`, `pnpm lint:check`, the e2e specs it touches, CI green on the preview. UI PRs also get the `verify` skill (open the screen, click every new control) before "done".

## PR 1: WhatsApp reminders

1. Skip reason. Add `remindedRecently` to `SKIP_REASONS` (`src/lib/email-campaign.ts`); the schema picks it up through `SKIP_REASONS.map(v.literal)`. Add it to `SKIPPED_AT_SEND` in `convex/campaigns.ts` ("they were reminded in the last 7 days") and to the composer's `REASON_LABEL` ("Reminded in the last 7 days").
2. `skipReasonFor` (`convex/campaigns.ts`):
   - On WhatsApp, an invitation keeps today's hand-marked rule. A reminder instead gets `notInvited` when no invite `reachedThem` on either channel (a hand-marked one counts).
   - Then, for reminders on both channels: `remindedRecently` when any reminder send `reachedThem` with `(sentAt ?? _creationTime) > now - 7 days`, unless `includeAlreadySent`.
   - *(my call: `now` comes in through the options, so tests don't mock the clock.)*
3. `numberSkipReason`: the "already has this invitation" check runs for invitations only. It takes the kind and skips the check for a reminder.
4. `dispatchWhatsApp` takes the kind; `dispatch` already works it out and passes it. It calls `skipReasonFor(kind, …)` and `numberSkipReason` with it, and schedules the send with `kind`.
5. `convex/whatsapp/send.ts`:
   - `sendInvite` takes an optional `kind` (default invite) and passes it on retries. *(my call: an arg on the action, not a second action; retries, capture and status handling stay shared.)*
   - Read `WHATSAPP_REMINDER_TEMPLATE`. `sendTemplate` picks by kind: invitations keep `${WHATSAPP_INVITE_TEMPLATE}_${eventsKey}` and the header image; reminders use the reminder template as is, with no header and body params `display_name`, `password`, `reply_by` only, plus the same URL button.
   - A reminder needs no image, so the image check is for invitations only. A missing reminder template fails the row with "WhatsApp is not set up", as a missing invitation template does.
   - *(my call: reminders reuse `whatsAppInviteParams`; the stored `params` shape doesn't change, and `events` goes unused.)*
6. `.env.example`: `WHATSAPP_REMINDER_TEMPLATE=` under the invitation one, with a one-line comment.
7. Composer (`src/components/admin/email-composer.tsx`):
   - Drop the forced `whatsApp ? "invite" : emailKind`; the kind picker works on WhatsApp.
   - The WhatsApp preview shows the reminder text when the kind is reminder.
   - The include switch shows for reminders when anyone is skipped as `remindedRecently`: "Also remind the N reminded in the last 7 days". It sets the same `includeAlreadySent`.
8. Fix the stale comment on `recordVisit` (`convex/rsvp.ts`, about L485): WhatsApp does report reads now, through the status webhook.
9. Tests:
   - `convex/campaigns.test.ts`: a WhatsApp reminder with no invite is `notInvited`; a hand-marked invite counts as invited; an email reminder 3 days ago skips a WhatsApp reminder, 8 days ago doesn't, a bounced one doesn't count, a queued one does; the include switch lets them through; `numberSkipReason` never says "already sent" for a reminder; dispatch re-checks with the run's kind.
   - `convex/whatsapp/send.test.ts`: a reminder uses `WHATSAPP_REMINDER_TEMPLATE` with no header and no events suffix; an invitation is unchanged; a missing reminder template fails the row.
   - `email-composer.test.tsx`: Reminder can be picked on WhatsApp and shows the reminder preview; the include switch shows for reminders with the right count.
   - Check: all of the above, plus the existing WhatsApp e2e spec still green.
10. Template wording for Lucien. `reply_by` arrives as a whole sentence ("Please reply by …" or "Please reply when you can."), so the template uses it as its own sentence:

    > Hi {{display_name}}, a gentle nudge from Laura & Lucien. We'd love to know if you can make it. {{reply_by}} The password for the site is {{password}}.

    Sample values for Meta: a fictional name, "Please reply by 1 March 2027.", and the fake password from the invitation's sample.

## PR 2: Controls redesign

1. Rules, pure, in `src/lib/party-filters.ts`, built on `TrackedParty` (design section "Clear for a first-time team"):
   - `tabOf(party)` returns replied, problems, needInviting or waiting, in that order. Everyone is all rows.
   - `statusOf(party, now)` returns one of the ten statuses in the status table's order, with its colour, next step and the four dots (done, waiting, not yet, failed).
   - Tests in `party-filters.test.ts`: every party in exactly one of the four tabs; the four counts add up to Everyone; a visit with no invitation is Need inviting; Problems clears once a resend goes out; a bounced email with a WhatsApp that went out is Waiting, not Problems; each status row, its button and dots; "Sending now" turns into "Sent, not arrived yet" after a day; "Reminded" gives "Can remind again on" the date 7 days on.
2. Server: `engagementOf` (`convex/admin.ts`) adds `latestInvite` and `latestReminder?: { channel; at }` as the design's type says, with `invitationArrived` and `inviteFailed` for the tabs. Add them to the `listParties` return validator and `TrackedParty`. Convex tests for each case in the design's Invitation column table.
3. Search: `tab` in `src/lib/schemas/admin-search.ts`, default `all`, with a test. Drop the Last seen param and the preset chips' params; keep old URLs parsing (unknown values fall back to the default).
4. Tabs (`src/routes/admin/index.tsx`): five tab cards (dot, big count, one-line hint) with counts that follow the search and filters; under them the picked tab's hint bar with its one primary button, which opens the composer with the tab's rows and the kind set. *(my call: shadcn Tabs with the table as the one panel, if it reads right to VoiceOver; else a link-style nav.)*
5. Filters popover: one "Filters (n)" button holding Wave, Whose, Link, Invited to and Invited via; a chip per active filter with ✕; Clear clears search and filters, not the tab. "Email bounced" leaves Invited via.
6. Page menu: ⋯ next to the title with Import CSV, Export CSV and Board/Table view; "+ Add party" stays as the one standing button.
7. Selection bar: a floating bar replaces `bulk-actions-bar.tsx`'s row: N selected, Send invitation (Send reminder on the two reminder tabs), Events ▾, Edit ▾, ⋯ (Mark sent on WhatsApp, Undo, Delete), ✕. Same handlers and `runBulkChunks`. Full width on phones.
8. "Where it's at" replaces Invited via in `guest-list-table.tsx`: the status pill, the sub-line ("WhatsApp · sent by Sam · 4 days ago", timeline's relative-time formatter), the four dots under a Sent / Arrived / Seen / Replied header, and a "What to do" column with the row's next-step button. Sent by: `createdBy` mapped to the account name, else the email's local part.
   - Check the number and Fix the email open the party drawer on the contact field; Try email instead opens the composer on email for that party.
8a. Help: the dismissible "New here?" guide (three steps, "Got it" in local storage behind try/catch) and the "What do these colours mean?" popover with the status key and the dots.
8b. Composer summary (`email-composer.tsx`): opens on "What will happen" (counts per channel, then each skip reason with names), "See exactly what they'll get" for the previews, one big "Send N invitations" button. After pressing: progress ("4 of 11 out"), the green "You can close this now" banner, Close and "Watch them in Waiting". *(waits on Lucien: per-guest channel pick means one press starts up to two runs; without it the toggle stays.)*
8c. Phones: tab chips that scroll sideways, one card per party with a full-width next-step button, selection bar stuck to the bottom.
9. Dashboard: the stats, funnel strip and Recent sends move to `/admin/dashboard`; /admin keeps the running run's one line.
10. Renames: "Send email" becomes "Send invitation"; the composer title follows the kind ("Send invitation to 3 parties", "Send reminder to 3 parties").
11. Tests: update `bulk-actions-bar.test.tsx`, `guest-list-table.test.tsx`, `email-composer.test.tsx`, `funnel-strip.test.tsx` (moved), `admin-search.test.ts`, and "Send email" in `e2e/admin/whatsapp-invites.spec.ts`. New e2e on admin-desktop and admin-iphone: pick a tab, press its primary button, the composer opens with the same count; select rows, the bar's Send opens the composer; the ⋯ menu reaches Import, Export, Board view, and the bar's ⋯ reaches Delete.
12. `verify` skill on dev at desktop and phone width: every tab, its count against the rows, each filter and chip, the ⋯ menu, the bar, the dashboard. Screenshots in the PR body.

## Rollout (with Lucien)

1. Agree the reminder wording (PR 1 step 10).
2. Lucien submits the template in Meta in the invitation's language and names it.
3. Set `WHATSAPP_REMINDER_TEMPLATE` on dev and prod once Meta approves it.
4. Prod: one reminder to Lucien's own phone; check the composer skips him for 7 days after.
5. Merge PR 2 when its preview passes `verify`.

## Unresolved

- Merge #40 + #42 now, so PR 1 can start from main?
- Invite cards (uncommitted, same files): own PR before PR 1, or after both?
- Reminder wording above OK, or yours?
- Composer: pick channel per guest, or keep toggle?
- Team: who, own logins?
- Guests split per person, or shared list?
- Phones, laptops, both?
