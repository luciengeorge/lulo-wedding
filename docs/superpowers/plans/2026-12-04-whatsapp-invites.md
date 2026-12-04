# WhatsApp invitations: build plan

Design: `docs/superpowers/specs/2026-12-04-whatsapp-invites-design.md` (approved 4 December 2026). This plan says in what order to build it and how each step is checked. Where it makes a call the design left open, it says so.

## Shape

Four PRs, stacked, merged in order. Each one ships on its own without breaking email.

1. **Phones**: parse and gather numbers; the import fills missing phones.
2. **Sending backend**: schema, rules, cap, send action, status webhook, brake, visits.
3. **Composer and drawer**: the WhatsApp view in /admin, run progress, sends in the party drawer, insights counts.
4. **Inbox**: inbound messages and media, reply, alert email, `/admin/messages`.

Lucien's Meta setup (design, "Meta setup") runs alongside in December. Nothing here needs it until the rollout steps at the end; all tests use the capture seam.

Every PR: `pnpm test`, `pnpm typecheck`, `pnpm lint:check`, the e2e specs it touches, CI green on the preview. UI PRs also get the `verify` skill (open the screen, click every new control) before "done".

## PR 1: Phones

1. Add `libphonenumber-js`; import from `libphonenumber-js/max` only in Convex and admin code, never on guest pages (its metadata is large). Check: `pnpm build` and the guest bundle size does not move.
2. `src/lib/phones.ts`:
   - `parsePhones(raw)` returns `{ numbers: { e164, country }[], unreadable: string[] }`. Splits on `, ; /` and new lines; strips U+200E, U+200F, U+202A to U+202E, U+2066 to U+2069, quotes, a leading `'` or `.`, spaces, dashes; drops empty slots; needs a leading `+`; no guessed country code.
   - `partyPhones(party, guests)` merges `contactPhone` and each `guests.phone`, deduplicated by E.164, keeping unreadable bits with their raw text.
   - Tests in `src/lib/phones.test.ts`, one per quirk in the design's guest-list list, plus US vs Canada on +1, a number in both `contactPhone` and a guest's phone, and a lone `+961` with too few digits.
3. Import (`convex/parties.ts`, about L245): a party with `editedInAdminAt` and no `contactPhone` gets the sheet's phone; every other field still skipped. Add `phonesFilled` to the import result and show it in the import toast. Test in the parties import Convex test: edited party with no phone gets it, edited party with a phone keeps its own.
4. Check on dev: import the sheet's CSV and compare `partyPhones` totals with the design's aggregates (309 parties with a number, about 355 numbers, 21 US). Report counts only.

## PR 2: Sending backend

Schema (`convex/schema.ts`):
- `campaigns.channel` optional `email | whatsapp`; `campaigns.stopReason` optional `spam | quality` *(my call: the composer has to say why a run stopped itself)*.
- `sends`: `waMessageId` (indexed), `readAt`, `errorCode`, `uncertain`; index `["channel", "to"]`; index `["channel", "sentAt"]` for the 24-hour count unless an existing index fits. Fix the `to` comment.
- `skipReason` gains `noPhone`, `usNumber`, `unreadablePhone`, `notOnWhatsApp`.
- `capturedWhatsApp` table, like `capturedEmails`.
- `visits.source` gains `whatsapp`; also `visitSource` in `convex/rsvp.ts:479`, `VISIT_SOURCES` in `src/lib/dashboard.ts:27`, and the label maps in `visits-chart.tsx:65` and `party-timeline.tsx:96`.

Steps:
1. **Rules.** Keep `skipReasonFor` for the party rules; a hand-marked WhatsApp row makes the whole party `alreadySent`. New pure `numberSkipReason(number, sendsForNumber, options)` for unreadable, US, `notOnWhatsApp` (an earlier 131026), and `alreadySent` (a send to this number from this party that is sent, delivered, read, or `uncertain`). "Include already sent" lifts only the last. Tests in `convex/campaigns.test.ts`: two-number party with one failed, number added after a run, same number in two parties, uncertain counts as reached.
2. **Message.** `whatsAppInviteParams(kind, party, guests, link)` beside `invitationMessage` (`convex/campaigns.ts:164`), from the same fields: display name, events line from `RSVP_EVENTS` and `EVENT_DATES`, reply-by sentence (with and without `RSVP_DEADLINE`), button parameter `<token>?s=<sendId>`. No new lines in any parameter. Tests for each events combination.
3. **Template text.** Draft the template body from the email's wording, with the three named parameters, as a short note in the PR. Lucien approves it before he submits it to Meta (setup step 8).
4. **Cap.** Pure `planSlots({ now, limit, spare: 10, recent, count, spacingMs: 2000 })`: `recent` is the send times of unique numbers reached in the last 24 hours. Returns a time per message: the first `limit - spare - recent` from now, 2 s apart; each later one 24 h 5 min after the slot it takes. Tests: empty window, part-full window, more than two days of overflow, the 10 spare.
5. **Tier.** `internal.whatsapp.account.read` action: messaging limit and quality from the Graph API (endpoint from Meta's current docs); falls back to `{ limit: 250, quality: unknown }`. Not cached *(my call: one call per composer open is cheap and never stale)*.
6. **Start a run.** `admin.prepareCampaign` and `admin.startCampaign` take `channel`. WhatsApp writes one `sends` row per number, `to` = E.164, and schedules `campaigns.dispatch` at `planSlots` times. `prepareCampaign` returns the now / later counts and the first later time so the composer can print it. `clientRequestId` idempotency stays. A real run is refused while `WHATSAPP_INVITE_IMAGE_URL` is unset. Convex tests: overflow run, idempotent double start.
7. **Dispatch.** `campaigns.dispatch` re-checks party and number rules (minus its own row). If the 24-hour window is full, it reschedules itself at the next free slot. Then schedules `internal.whatsapp.send.sendInvite`.
8. **Send action** (`convex/whatsapp/send.ts`), modelled on `convex/email/send.ts`: one `GRAPH_VERSION` constant; template message with image header by URL, body parameters, button parameter; `biz_opaque_callback_data` = sendId.
   - With `E2E_CAPTURE_WHATSAPP=1`: write `capturedWhatsApp`, mark sent, no network.
   - 200: store `wamid`, mark sent.
   - 429, 130429, 131056 before acceptance: retry with backoff, at most 3 tries.
   - Other 4xx with a code: mark failed with `errorCode` and a plain reason.
   - Timeout or dropped connection: mark `uncertain`, no retry.
   - Phone numbers are never logged in full.
9. **Status webhook** (`convex/http.ts`): `GET /whatsapp-webhook` answers the verify challenge; `POST` checks `X-Hub-Signature-256` with `verifyHmac` from `convex/lib/webhook.ts` (extend it if it lacks the `sha256=` hex form), answers 200, and passes the body to an internal mutation. Pure `applyWhatsAppStatus(row, event)`: never moves back, sets `deliveredAt` / `readAt` (and `deliveredAt` if missing) / `failedAt`, `errorCode`, reason; a status for an `uncertain` row settles it. Rows are found by `biz_opaque_callback_data`, then `waMessageId`. Tests: out of order, twice, read before delivered, failed after sent, signature good / bad / missing.
10. **Spam brake.** In the status handler and the send action: 3 consecutive 131048 or 131049 failures in a run, or a `phone_number_quality_update` to red, stops open WhatsApp runs exactly like `cancelCampaign` with `stopReason` set, and sends one email to `SUPPORT_EMAIL` through a new small helper `convex/email/alert.ts` (reused by the inbox). Tests: brake fires once, a success between failures resets the count.
11. **Uncertain cron.** In `convex/sends.ts` next to `reconcileQueued`, plus a `crons.ts` entry: WhatsApp rows queued with no `wamid` and no pending job after 10 minutes become `uncertain`. `admin.resendWhatsApp(sendId)` clears one uncertain row by queueing a fresh send to that number. Test: uncertain then late webhook, uncertain then resend.
12. **Visits.** `rsvp.recordVisit` takes the source from the send's channel when the `sendId` belongs to the party; `getRsvp` keeps passing `s`. Test: email link counts email, WhatsApp link counts whatsapp, a foreign `sendId` stays `link`.
13. **Env.** Names into `.env.example` under a WhatsApp heading, with comments, no values. `E2E_CAPTURE_WHATSAPP=1` in `scripts/e2e/backend.mjs:215`; `convex/e2e.ts` gets `latestWhatsApp`, `whatsAppCount`, and a helper that feeds a status payload to the internal handler.

## PR 3: Composer and drawer

1. **Composer** (`src/components/admin/email-composer.tsx`): an Email | WhatsApp switch over the same selection. WhatsApp view:
   - Preview as a WhatsApp bubble (image, text, button) for the selected party, using the admin's existing tokens and components.
   - Who gets it in parties and numbers; who is left out and why, unreadable numbers shown raw.
   - "240 go now. 115 go tomorrow from 21:30." in local time from `prepareCampaign`.
   - Number quality and tier from the account action.
   - Send a test to a typed number (remembered in `localStorage`, wrapped in try/catch), `test=1` link, no `sends` row.
   - Send N; while running: sent, delivered, read, failed, waiting, Stop; a stopped-by-brake run says why.
   - A missing image env shows one line and disables Send N, not the test.
2. **Recent runs** (`recent-sends.tsx`): show the channel.
3. **Party drawer** (`party-timeline.tsx`): WhatsApp sends with ticks and reasons; uncertain rows read "May not have gone" with "Send again".
4. **Insights and dashboard**: WhatsApp sends and visits counted beside email.
5. **e2e** `e2e/admin/whatsapp-invites.spec.ts` on the capture seam: compose, test send, a run with overflow text, Stop, a delivered then read status shown in the drawer, uncertain row and Send again. Plus phone sizes, like the other admin specs.

## PR 4: Inbox

1. Schema `whatsappMessages` as in the design, plus `alertedAt` on inbound rows *(my call: simplest way to keep "once per conversation per hour")*. Indexes: `["phone", "at"]`, `["waMessageId"]`, unseen inbound.
2. Webhook messages: store once per `wamid`; media rows schedule an action that fetches the media URL with the token and stores the file (`ctx.storage.store`, as in `convex/storage.ts:66`). Unknown numbers stored too.
3. Alert: on an inbound message, if no inbound in this conversation has `alertedAt` in the last hour, email `SUPPORT_EMAIL` with the party name(s) and a link to the conversation.
4. Reply: `admin.replyWhatsApp(phone, text)` checks the last inbound is under 24 h old, writes an outbound row with `sentBy` from `requireAdmin`, and schedules a text send; statuses update it through `applyWhatsAppStatus` by `wamid`. Capture seam covers it.
5. `admin.markConversationSeen(phone)` sets `seenAt` when an admin opens it.
6. UI: `/admin/messages` route (conversations, newest first, unseen first, unknown numbers listed); nav item with the unseen count in `src/routes/admin.tsx`; the party's conversation and reply box in the drawer; past 24 h the box says why it cannot send.
7. Tests: Convex (twice-delivered message, media stored, alert once per hour, reply refused after 24 h, shared number shows both parties) and e2e (inbound seeded, shown, answered, seen clears the count).

## Rollout (with Lucien)

1. December: Lucien does Meta setup steps 1 to 7 and puts the secrets in the dev deployment's env.
2. Dev, Meta's test number, the couple's own phones: a full run. Confirm the button keeps `?s=`; if Meta drops it, move the send id into the path (route change) before going on.
3. Template approved by Meta; invitation image ready; `WHATSAPP_INVITE_IMAGE_URL` and the rest set on prod.
4. Prod: one test send to Lucien's phone, a reply, check it lands in `/admin/messages`.
5. January: the real run.

## Unresolved

- None blocking. The template wording comes to Lucien in PR 2.
