# WhatsApp invitations from /admin

Status: approved by Lucien, 4 December 2026. Build plan: `docs/superpowers/plans/2026-12-04-whatsapp-invites.md`.

## Why

Most guests live on WhatsApp, in Lebanon, the UK and France. Email reaches them, but a WhatsApp message from Laura & Lucien is what they will see and act on. Today the couple can only mark a party "invited on WhatsApp" by hand after sending from their own phones (`admin.markInvitedOnWhatsApp`). That means about 355 messages typed or pasted one at a time, no proof of delivery, and replies scattered across two personal phones.

The invitations go out around January 2027. Lucien, or Tandem (the planners, who already work from /admin), presses one button and the invitations go.

## Goals

- From /admin, send each party's invitation by WhatsApp to every number the party has: one message per number, each with the party's own greeting and RSVP link.
- The sender never hits a quota wall. Past Meta's daily cap, the rest queue and go out on their own when the cap frees up. The composer says when.
- See what happened to each message: queued, sent, delivered, read, failed (with a reason a person can act on).
- Guests' replies land in /admin, under the party they belong to, and the couple or Tandem can answer from there.
- Visits from a WhatsApp link count as WhatsApp in the funnel and insights, not as email.
- Same message as the email, with the same dynamic parts: name, the events they are invited to, their link, the reply-by date when set.

## Non-goals

- Reminders, updates or receipts by WhatsApp. Invitations only for now; the data model leaves room for a reminder template later.
- Business verification with Meta. Nice to have (it lifts the cap from 250 to 2,000 a day) but not needed: the queue covers it.
- Using the couple's personal WhatsApp numbers or the WhatsApp Business app on the new number (coexistence). That needs a partner (Telnyx, 360dialog, Infobip) and is not worth it here.
- Group messages, broadcast lists, or messages to anyone who is not a party on the guest list.
- Translating the message. It is in English, like the email.
- Starting a fresh conversation with a guest more than 24 hours after their last message. WhatsApp only allows that with another approved template; not in this version.

## Anti-goals (would make this a failure even if it works)

- A guest gets the same invitation twice because of a retry, a double click or an overlapping run.
- A guest gets someone else's link or name.
- Replies are lost or sit unseen for days.
- The new number gets flagged as spam and blocked mid-send, leaving half the list uninvited.
- Meta credentials, the guest password, or guests' phone numbers end up in the public repo, logs or PR text.
- The couple have to work out quotas, time zones or retries by hand.

## Constraints

**Meta (WhatsApp Cloud API).**
- Needs a Meta business portfolio, a developer app with the WhatsApp product, a card on file, and a new phone number not already on WhatsApp.
- A business-started message must use a template Meta has approved. An invitation will be classed as marketing. Approval takes up to 24 hours.
- Unverified accounts can start conversations with 250 unique numbers per rolling 24 hours. Messages that answer a guest inside 24 hours of their last message do not count and are free.
- Marketing templates cannot be sent to US numbers (+1 US). Canadian numbers are fine.
- Per-message price, roughly: Lebanon $0.04, UK $0.06, France $0.09. Whole list about $20.
- Status webhooks: sent, delivered, read (only if the guest has read receipts on), failed. They can arrive out of order. Meta retries webhooks, so they can arrive twice.
- Inbound messages arrive by the same webhook. Media in them (photos, voice notes) is only downloadable for a short time, from Meta, with the token.
- Template parameters cannot contain new lines, and the body cannot start or end with a parameter.
- The send endpoint has no idempotency key.
- Errors that matter: 131026 (number not on WhatsApp or cannot receive), 131049 (Meta held back a marketing message to that user), 131048 (spam rate limit), 130472 (user is in a Meta experiment), 130429 and 131056 (throughput).
- The number is API-only. Nobody can open it in a phone app, so /admin is the only place its messages can be read.

**The guest list.** From the finalised guest-list sheet, aggregates only:
- 402 parties. 309 have at least one number; 93 have none.
- 46 parties list two numbers, so about 355 numbers.
- 21 US numbers (cannot get a marketing template), 12 Canadian (fine).
- Mostly Lebanon, UK and France.
- Messy cells: comma-separated E.164 with a leading `'`, hidden direction marks (U+202A, U+202C), missing spaces, 10 cells starting with a comma (empty first slot), one stray `.` prefix, one probable wrong country code (+963 where +961 was meant; the couple should check it in the sheet).
- 2 numbers appear in two parties each.

**This codebase.**
- Phones reach Convex through the CSV import (`src/lib/guest-csv.ts`, column "Phone" or "Phone(s)") into `parties.contactPhone`, free text. `guests.phone` is free text typed in /admin.
- A re-import skips any party edited in /admin (`convex/parties.ts`, `editedInAdminAt`), so phones added to the sheet would not reach those parties.
- The email pipeline already has runs (`campaigns`), one `sends` row per message, a dispatch job that re-checks the rules when each message goes, Stop, skip reasons, and Resend webhooks mapped by a pure function (`sends.applyEmailEvent`).
- `sends` already has `channel: "email" | "whatsapp"`. Hand-marked WhatsApp invites are `sends` rows with no `to` and status `sent`.
- `getRsvp` (`src/lib/functions/rsvp.ts`) labels any visit with `?s=` as email.
- Admins are whoever is in the Convex env `ADMIN_EMAILS` and signed in with a verified email. Tandem gets in by being added there.
- The repo is public. Secrets live in Convex env only. Tooling: oxlint, oxfmt, tsgo, vitest, Playwright e2e on preview deployments with capture seams instead of real providers.

## Approaches

**A. Cloud API, built into the email pipeline (picked).** WhatsApp becomes a second channel on the same runs, `sends` rows, dispatch, Stop, skip reasons and stats. Adds a webhook, a send action, a cap-aware scheduler and an inbox. Biggest build, plus Meta setup by the couple. One Send button; the queue handles the cap; delivered and read ticks; replies in /admin.

**B. Cloud API, kept separate.** Same sending, own tables and screens. Email code untouched, but Stop, skip rules and progress get built twice, and the funnel and insights do not count WhatsApp unless they are taught a second source.

**C. Tap-to-send links.** /admin shows a `wa.me` link per number with the text filled in; the couple tap send on their own phones. No Meta setup, no cost. But about 355 taps by hand, the image attached by hand each time, no ticks, no inbox, and a burst from a personal or new number risks a spam ban.

Lucien picked A: it is the only one that gives one button, automatic queueing, delivery status and a shared inbox, and it reuses the rules that already protect email runs.

## Decided by Lucien

1. One message per number a party has (each guest with a number gets one).
2. A new number for this, not his or Laura's.
3. Verify the business if easy; otherwise spread the sends automatically so the sender is never told they hit a quota. Messages over the cap queue themselves.
4. Sending around January 2027.
5. Same dynamic text as the email. The invitation image is not ready yet.
6. Lucien or Tandem sends from /admin.
7. Numbers come from the guest-list sheet now being finalised.
8. Replies: an inbox in /admin, shown under each party, answered from there.
9. Approach A.

## Design

### Meta setup (Lucien does this, in December)

1. Get a new number that can receive an SMS or a call and has never been on WhatsApp (or delete its WhatsApp account first).
2. Create a Meta business portfolio, then a developer app of type Business with the WhatsApp product, linked to that portfolio.
3. Add the number, verify it, and set the display name (e.g. "Laura & Lucien"), the monogram as profile photo, and a short "about". Meta reviews the display name; allow a few days.
4. Add a card to the WhatsApp account.
5. In business settings, create a system user, give it the app and the WhatsApp account, and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.
6. Put the secrets in Convex env yourself (never in chat, the repo or the vault): token, app secret, a random verify token. Share the phone number ID and WhatsApp account ID; they are not secret.
7. In the app's WhatsApp configuration, set the webhook URL to `https://<prod deployment>.convex.site/whatsapp-webhook` with the verify token, and subscribe to `messages`, `phone_number_quality_update` and `account_update`.
8. Approve the template wording (drafted from the email), then submit it with a stand-in image.

Development runs first against Meta's free test number, which can message up to five verified numbers, on the dev deployment.

### Phone numbers

- **Source.** Numbers come from `parties.contactPhone` plus each guest's `guests.phone`, deduplicated within the party. *(My call: including guest phones honours "each guest with a number".)*
- **Import.** A re-import fills `contactPhone` on a party edited in /admin when that party has no phone yet, including one cleared in /admin (to drop a number for good, remove it from the sheet too). Every other field keeps the "admin edits win" rule. The import summary says how many were filled. *(My call.)*
- **Parsing**, in one pure, unit-tested function in `src/lib/`: split on commas, semicolons, slashes and new lines; strip invisible marks (U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069), quotes, a leading `'` or `.`, spaces and dashes; drop empty slots; require a leading `+` and parse with `libphonenumber-js` (new dependency, "max" metadata so +1 splits into US and Canada). No guessing of a missing country code. *(My call: a wrong guess sends someone's invitation to a stranger.)*
- **Unreadable numbers** are not sent and are listed in the composer with the raw text, so the couple fix them in the sheet or /admin.
- **The same number in two parties** gets both messages, each with its own party's name and link. *(My call: they are different invitations.)*

### The message

- One marketing template, English, with an image header, a body built from the email's text, and one URL button "Reply to the invitation".
- **Body parameters** (named): the party's display name; the events, as one line built by code from `RSVP_EVENTS` and `EVENT_DATES` (e.g. "the wedding on Saturday 17 July 2027 and brunch on Sunday 18 July"); the reply-by date, written as a sentence that reads well when no deadline is set. *(My call: one template whose events part adapts, instead of one template per combination of events; fewer approvals, same text for everyone.)* Built by a sibling of `campaigns.invitationMessage`, from the same named fields, so no private notes leak.
- **Button URL**: the template holds `https://www.lauralucien.com/rsvp/{{1}}`; the parameter is `<token>?s=<sendId>`. The builder confirms on a test send that the query survives; if not, the send id moves into the path.
- **Image**: the header image is passed with each send by URL, from Convex env `WHATSAPP_INVITE_IMAGE_URL` (e.g. a file in Convex storage). Until it is set, the composer allows test sends with the stand-in but refuses a real run, with a line saying why. *(My call: keeps the image out of the public repo and lets it change without a new template.)*
- Template name and language come from Convex env (`WHATSAPP_INVITE_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`).

### Data

- `campaigns.channel`: optional `"email" | "whatsapp"`; absent means email, so old rows need no migration.
- `sends`, for WhatsApp: one row per number. `to` holds the E.164 number (fix the "Absent for WhatsApp" comment; hand-marked rows still have none). New `waMessageId` with an index, new `readAt`, new `errorCode`, new `uncertain` flag. Status stays on the existing scale: a read sets `readAt` and, if missing, `deliveredAt`. New index on `["channel", "to"]` to find a number's sends.
- `skipReason` gains `noPhone`, `usNumber`, `unreadablePhone`, `notOnWhatsApp`. The email composer never produces them.
- New table `whatsappMessages`, the inbox: `phone` (E.164), `direction` (`in` | `out`), `kind` (text, image, audio, video, document, sticker, reaction, button, other), `body` (text or caption), `mediaStorageId` (optional), `waMessageId` (unique, so a repeated webhook is ignored), `at`, for outbound `status` and `sentBy` (admin email), for inbound `seenAt` (set when an admin opens the conversation). Indexes by phone and time, by `waMessageId`, and unseen inbound.
- A conversation is keyed by phone number. Its parties are the parties we sent to at that number (via the new `sends` index), so a shared number shows both. A number we never messaged shows as "unknown number".
- `visits.source` gains `whatsapp`.

### Sending a run

- The composer gets an Email | WhatsApp switch over the same selection. `admin.prepareCampaign` and `admin.startCampaign` take `channel`; WhatsApp rows are written per number.
- **Rules per party** (same as email): replied, declined on the sheet, invited to no events. A party marked "invited on WhatsApp" by hand is `alreadySent` as a whole, since we cannot tell which number it went to.
- **Rules per number**: unreadable, US, a number that failed before with 131026 (`notOnWhatsApp`), or `alreadySent` when that number already has an API invite from this party that reached it or may have (see "uncertain" below). "Include already sent" lifts only that last rule. *(My call: checked per number, so a two-number party where one failed, or a number added after the first run, gets its message without the other number getting a second copy. It also stops the second number in the same run from being cancelled by the first.)*
- Numbers that failed for any other reason are tried again in a later run, which is how "retry failed" works.
- `campaigns.dispatch` re-checks all of this when each message's turn comes, as it does for email, leaving out only its own row.
- **The cap.** At the start of a run, read the account's messaging tier from the Graph API; if that fails, use 250. Keep 10 spare for tests and one-offs. Count unique numbers we started a conversation with in the last 24 hours (WhatsApp `sends` rows that reached Meta). The first messages up to the room left go now, 2 seconds apart *(my call: gentle on a new number)*; each later one is scheduled 24 hours and 5 minutes after the message whose slot it takes. A dispatch that finds the window full anyway reschedules itself instead of failing. Because the overflow goes at the same time of day as the first batch, a run started at a sensible hour finishes at one.
- **The composer says it plainly**, in the admin's local time: "240 go now. 115 go tomorrow from 21:30." No error, no quota language.
- **Stop** cancels everything not yet handed to Meta, today's and tomorrow's.
- **The send action** (`convex/whatsapp/send.ts`): POST to the Graph API messages endpoint for the phone number ID, version pinned in one constant, with the send id in `biz_opaque_callback_data` so every status webhook can find its row even without a `wamid`. On success, store the `wamid`. On a clear refusal (HTTP 4xx with an error code, or 429 / 130429 / 131056 before acceptance), retry briefly with backoff where it makes sense, else mark failed with a plain reason.
- **Uncertain sends.** On a timeout or dropped connection, do not retry. Mark the row `uncertain`. So does a cron for WhatsApp rows left queued with no `wamid` and no pending job for 10 minutes (today's `reconcileQueued` handles email only). An uncertain number counts as reached, so no run resends it. A later status webhook, matched by the send id, settles the row either way. In the party drawer an uncertain row reads "May not have gone" with a "Send again" button for that one number. *(My call: there is no idempotency key, the number has no phone app to check, and a duplicate invitation is worse than one click.)*
- **Spam brake.** If Meta answers a run with 131048 (spam rate limit) or 131049 on several messages in a row (builder picks the threshold, around 3), or the number's quality drops to red, the run stops itself exactly like Stop, the composer says why, and `SUPPORT_EMAIL` gets one email. Starting a new run later picks up whoever is left. The webhook also subscribes to `phone_number_quality_update` and `account_update`, and the composer shows the number's quality and tier. *(My call: protects the "blocked halfway through the list" anti-goal by reusing Stop, with no new "paused" state.)*
- **Capture seam**: with `E2E_CAPTURE_WHATSAPP=1`, the action records the message in a `capturedWhatsApp` table and marks the row sent, like `E2E_CAPTURE_EMAILS`. Capturing deployments hold no Meta credentials.
- **Test send**: "Send a test" sends one party's message to a number the admin types (remembered in the browser), marked as a test, with a `test=1` link, and no `sends` row. It counts toward the cap.

### The webhook

- `GET /whatsapp-webhook` answers Meta's verification when `hub.verify_token` matches `WHATSAPP_VERIFY_TOKEN`.
- `POST /whatsapp-webhook` checks `X-Hub-Signature-256` (HMAC SHA-256 of the raw body with `WHATSAPP_APP_SECRET`) and refuses anything else. It answers 200 fast and hands the payload to an internal mutation.
- **Statuses** go through a pure `applyWhatsAppStatus(row, event)`, unit-tested like `applyEmailEvent`: never moves a row backwards, sets `deliveredAt` / `readAt` / `failedAt`, records `errorCode` and a readable reason (e.g. 131026 → "This number is not on WhatsApp"). The same applies to outbound inbox replies.
- **Messages** are stored in `whatsappMessages`, once per `wamid`. Media is downloaded by an action into Convex storage on arrival, so nothing expires unread.
- **New-message alert.** *(My call, open to change: email `SUPPORT_EMAIL` when a guest writes, at most once per conversation per hour, with the party's name and a link to it in /admin. The number is API-only, so without this a reply waits until someone opens /admin.)*

### Visits

`rsvp.recordVisit` sets the source from the send's channel when the `sendId` belongs to that party, so `getRsvp` keeps passing `s` and old email links keep working. *(My call: Convex decides, not a new URL parameter.)*

### /admin

- **Composer**: the WhatsApp view shows a preview styled like a WhatsApp bubble (image, text, button) for the selected party; who gets it, in parties and numbers; who is left out and why, with unreadable numbers shown raw; the now / tomorrow split; Send test; Send N. While a run is going: sent, delivered, read, failed, waiting, and Stop. Recent runs show their channel.
- **Party drawer**: WhatsApp sends with their ticks and reasons, and the party's conversation with a reply box. The box works within 24 hours of the guest's last message; after that it says why it cannot.
- **Messages page** (`/admin/messages`): conversations, newest first, unseen first, with a count in the admin nav; unknown numbers listed too. *(My call: without a list, nobody knows which party wrote.)*
- **Insights and dashboard** count WhatsApp sends and visits.

### Secrets and env (Convex only)

`WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID`, `WHATSAPP_INVITE_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`, `WHATSAPP_INVITE_IMAGE_URL`, `E2E_CAPTURE_WHATSAPP`. Names go in `.env.example` with comments; values never leave Convex env. The logger already redacts `token` and `secret` keys; phone numbers are not logged in full.

### Tests

- Unit: phone parsing (every quirk above), the events line, `applyWhatsAppStatus`, skip rules per party and per number, the cap scheduler's maths, signature check.
- Convex functions: a run with overflow, Stop across days, a webhook delivered twice, out-of-order statuses, a two-number party where one number failed, an uncertain send settled by a late webhook, the spam brake.
- e2e on preview with the capture seam: compose, test send, run, Stop, an inbound message shown and answered.
- Before the real send: a full run on Meta's test number to the couple's own phones, then a test send of the real template on prod.

## Left to the builder

- Exact Graph API version, payload shapes and media download flow, from Meta's current docs.
- Whether the composer is one component with a switch or two views; the bubble preview's look within the existing admin design system.
- Wording of skip reasons, error reasons and empty states, in the voice of the existing /admin copy.
- Whether to read the tier from the phone number or the account endpoint.
- How the inbox polls or subscribes (Convex queries make this live by default).
- Splitting the work into PRs (likely: phones and parsing; send pipeline and webhook; inbox; UI polish).

## Open questions

None. A builder check raised three gaps (already-sent per party or per number; sends whose outcome is unknown; a run that keeps going while Meta flags spam). All three are settled above as my calls.
