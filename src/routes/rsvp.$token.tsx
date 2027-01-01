import type { FunctionReturnType } from "convex/server";

import { createFileRoute, lazyRouteComponent, Link, notFound, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import z from "zod";

import type { GuestDraft } from "@/components/rsvp/guest-card";
import type { ReplyGuest, ReplyIssue } from "@/lib/rsvp-rules";

import { api } from "@/../convex/_generated/api";
import { EVENT_DATE } from "@/components/rsvp/event-chips";
import { BOX_FIELD_CLASS, LabelledField, OutlineButton, PrimaryButton } from "@/components/rsvp/fields";
import { emptyGuest, GuestCard } from "@/components/rsvp/guest-card";
import { CardLabel, RsvpCard, RsvpHeader, RsvpIntro, RsvpShell } from "@/components/rsvp/rsvp-shell";
import { convexErrorMessage } from "@/lib/convex-error";
import { FEATURES } from "@/lib/flags";
import { isGuestUnlocked, requireGuestUnlocked, unlockWithToken } from "@/lib/functions/guest-gate";
import { getHomeContent } from "@/lib/functions/home-content";
import { getRsvp, submitRsvp, VisitViaSchema } from "@/lib/functions/rsvp";
import { invitedEvents, isBlankCard, RSVP_EVENTS, validateReply } from "@/lib/rsvp-rules";
import { seo } from "@/lib/seo";

/**
 * `s` is the send an email link came from; `via` is how a guest without a link
 * got here. Both only label the visit, so junk in either is dropped, not refused.
 * `home` opens the film first. A `test` copy never remembers the party or records a visit.
 */
const flag = z
  .union([z.literal(1), z.literal("1")])
  .optional()
  .catch(undefined);
const RsvpSearchSchema = z.object({
  s: z.string().max(64).optional().catch(undefined),
  via: VisitViaSchema.optional().catch(undefined),
  test: flag,
  home: flag,
});

export const Route = createFileRoute("/rsvp/$token")({
  validateSearch: RsvpSearchSchema,
  beforeLoad: async ({ location, params, search }) => {
    // Unfinished work must be unreachable, not merely unlinked. A guest who
    // guessed the path should get the 404 the rest of the site gives.
    if (!FEATURES.rsvp) throw notFound();
    // The invitation loader validates the link itself, even on a shared device.
    if (search.home || (await isGuestUnlocked())) return;
    // A valid link is its own way in. Only a dead one gets the name search. A test
    // copy the couple opened is let in without this device becoming that party.
    if (await unlockWithToken({ data: { token: params.token, remember: search.test === undefined } })) return;
    return requireGuestUnlocked(location.href);
  },
  loaderDeps: ({ search }) => ({
    s: search.s,
    via: search.via,
    test: search.test !== undefined,
    home: search.home !== undefined,
  }),
  // Loaded on the server, so the invitation is in the first response rather than
  // a round trip later, and so the page does not depend on the browser's Convex
  // client, which holds queries until an auth token a guest will never have.
  loader: async ({ params: { token }, deps: { home, ...link }, location }) => {
    if (!home) return getRsvp({ data: { token, ...link } });

    const invitation = await getHomeContent({ data: { link: { token, ...link } } });
    if (invitation) return { invitation };
    await requireGuestUnlocked(location.href);
    return null;
  },
  // Masking an already rendered link must not record a second visit.
  shouldReload: ({ deps, cause }) => (deps.home && cause === "stay" ? false : undefined),
  head: ({ match }) => ({
    meta: seo({
      title: match.search.home ? undefined : "RSVP",
      description: "Reply to Laura and Lucien's invitation.",
      path: "/rsvp",
      noPreview: true,
    }),
  }),
  component: RsvpPage,
  // Only reached on a client-side navigation between invitations; the first load
  // arrives already rendered.
  pendingComponent: RsvpSkeleton,
});

type SubmitPayload = Parameters<typeof submitRsvp>[0]["data"];
type Submit = (payload: SubmitPayload) => Promise<void>;
/** Held above the form, so the thank-you screen can say where the copy went. */
type ContactEmail = { value: string; set: (value: string) => void };

/** Taken from the query itself, so the screens cannot drift from what it returns. */
type RsvpData = NonNullable<FunctionReturnType<typeof api.rsvp.getByToken>>;

const InvitationHome = lazyRouteComponent(() => import("@/components/wedding/home"), "Home");

function RsvpPage() {
  const { token } = Route.useParams();
  const data = Route.useLoaderData();

  const navigate = Route.useNavigate();
  const showInvitation = data && "invitation" in data && !data.invitation.rsvp?.test;
  useEffect(() => {
    if (!showInvitation || window.location.pathname === "/") return;
    // Keep this tab's route and loader data, but give guests a safe URL to share.
    void navigate({
      to: "/rsvp/$token",
      params: { token },
      search: true,
      state: (state) => ({ ...state, invitationOpened: true }),
      mask: { to: "/", unmaskOnReload: true },
      replace: true,
      resetScroll: false,
    });
  }, [navigate, showInvitation, token]);

  if (data === null) return <NotFound />;
  if ("invitation" in data) return <InvitationHome data={data.invitation} />;

  return <RsvpFlow token={token} data={data} />;
}

function RsvpFlow({ token, data }: { token: string; data: RsvpData }) {
  const router = useRouter();
  const { party, deadlinePassed } = data;
  const events = invitedEvents(party);

  /**
   * Re-runs the loader, so the confirmation shows what was actually stored.
   * `sync` waits for the fresh data; without it the reload runs in the background
   * and the confirmation paints the previous answers first.
   */
  const submit = async (payload: SubmitPayload) => {
    await submitRsvp({ data: payload });
    await router.invalidate({ sync: true });
  };

  const hasReplied = party.respondedAt !== undefined;
  // A party who already answered opens on what they said, not on the form again.
  // `earlyDecline` came from the spreadsheet, so treat it as an answer too.
  const [replying, setReplying] = useState(!(hasReplied || party.earlyDecline));
  // Starts empty: the address on file is never sent to the page (see guestFacingParty).
  const [email, setEmail] = useState("");
  const contactEmail = { value: email, set: setEmail };

  // Nothing to answer yet: the couple have not chosen this party's events.
  if (events.length === 0) return <NoEventsYet />;
  if (deadlinePassed) return <ClosedSummary data={data} />;
  // Both ways out of the confirmation lead to the guest list: "change our reply"
  // and, for a party that declined, "actually, we can come".
  if (!replying) return <Confirmed data={data} emailedTo={email.trim()} onChange={() => setReplying(true)} />;
  return (
    <ReplyForm
      token={token}
      data={data}
      contactEmail={contactEmail}
      submit={submit}
      onDone={() => setReplying(false)}
    />
  );
}

/* ----------------------------------------------------------------- the reply */

/**
 * A card marked not coming is sent as blank, which is how the server reads "this
 * person is not coming": a guest's own card is removed, and someone the couple
 * named stays on the list as a "no". Blank here also keeps it out of the checks,
 * so nobody is asked which days a person who is not coming will attend.
 */
function toReplyGuests(drafts: GuestDraft[]): ReplyGuest[] {
  return drafts.map((draft) =>
    draft.notComing
      ? { firstName: "", lastName: "", isPlusOne: draft.isPlusOne, attending: {}, invitedTo: draft.invitedTo }
      : {
          firstName: draft.firstName,
          lastName: draft.lastName,
          isPlusOne: draft.isPlusOne,
          attending: draft.attending,
          invitedTo: draft.invitedTo,
        },
  );
}

type StoredGuest = RsvpData["guests"][number];

/** Invited events only: an answer to an event this person is not asked about is not theirs to see. */
function storedDraft(guest: StoredGuest): GuestDraft {
  const events = RSVP_EVENTS.filter((event) => guest.invitedTo[event.key]);
  return {
    guestId: guest._id,
    firstName: guest.firstName,
    lastName: guest.lastName,
    dietaryNotes: guest.dietaryNotes ?? "",
    isPlusOne: guest.isPlusOne,
    attending: Object.fromEntries(events.map((event) => [event.key, guest[event.key] === "yes"])),
    invitedTo: guest.invitedTo,
    addedByCouple: guest.addedByCouple,
    // A couple-named guest who said no to everything they were asked opens as
    // "cannot make it", the state the server stored when the card was cleared.
    notComing: guest.addedByCouple && events.length > 0 && events.every((event) => guest[event.key] === "no"),
  };
}

/** Issues keyed by card index, so each message can sit against its own field. */
function issuesByGuest(issues: ReplyIssue[]) {
  const byGuest = new Map<number, Record<string, string>>();
  const general: string[] = [];

  for (const issue of issues) {
    if (issue.guestIndex === undefined || !issue.field) {
      general.push(issue.message);
      continue;
    }
    const existing = byGuest.get(issue.guestIndex) ?? {};
    existing[issue.field] = issue.message;
    byGuest.set(issue.guestIndex, existing);
  }

  return { byGuest, general };
}

function ReplyForm({
  token,
  data,
  contactEmail: { value: contactEmail, set: setContactEmail },
  submit,
  onDone,
}: {
  token: string;
  data: RsvpData;
  contactEmail: ContactEmail;
  submit: Submit;
  onDone: () => void;
}) {
  const { party, guests: stored } = data;

  const initial = useMemo(() => {
    const named = stored.filter((guest) => !guest.isPlusOne).map(storedDraft);

    // Always as many cards as seats, so a party of four sees four.
    while (named.length < party.headCount) named.push(emptyGuest(party.defaultInvitedTo));
    return named;
  }, [stored, party.headCount, party.defaultInvitedTo]);

  const storedPlusOne = stored.find((guest) => guest.isPlusOne);
  const initialPlusOne = useMemo<GuestDraft | null>(
    () => (storedPlusOne ? storedDraft(storedPlusOne) : null),
    [storedPlusOne],
  );

  const [drafts, setDrafts] = useState<GuestDraft[]>(initial);
  const [plusOne, setPlusOne] = useState<GuestDraft | null>(initialPlusOne);
  const [note, setNote] = useState(party.guestNote ?? "");
  // Asks before a no goes in: "asked" from the can't-make-it button, "empty" when the
  // cards went in with nobody on them, which might be a slip.
  const [confirmingDecline, setConfirmingDecline] = useState<"asked" | "empty" | null>(null);
  const [issues, setIssues] = useState<ReplyIssue[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const all = plusOne ? [...drafts, plusOne] : drafts;
  const { byGuest, general } = issuesByGuest(issues);

  function editDrafts(next: GuestDraft[]) {
    setDrafts(next);
    setConfirmingDecline(null);
  }

  function editPlusOne(next: GuestDraft | null) {
    setPlusOne(next);
    setConfirmingDecline(null);
  }

  async function send(payload: Omit<SubmitPayload, "token" | "contactEmail" | "guestNote">) {
    setBusy(true);
    try {
      await submit({ token, contactEmail, guestNote: note || undefined, ...payload });
      onDone();
    } catch (error) {
      setFormError(convexErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(formEvent: React.FormEvent) {
    formEvent.preventDefault();
    if (busy) return;
    setFormError(null);

    // Nobody coming is a decline. The button and ticking "can't make it" say so
    // plainly; an untouched form might be a slip, so that one asks first.
    if (confirmingDecline === "asked") {
      await send({ declined: true, guests: [] });
      return;
    }
    if (toReplyGuests(all).every(isBlankCard)) {
      setIssues([]);
      if (!all.some((guest) => guest.notComing) && !confirmingDecline) {
        setConfirmingDecline("empty");
        return;
      }
      await send({ declined: true, guests: [] });
      return;
    }

    // The same rules the server enforces, run here first so a problem appears
    // next to its field rather than as a rejected submit.
    const found = validateReply(party, toReplyGuests(all), { existingPlusOne: Boolean(storedPlusOne) });
    setIssues(found);
    if (found.length > 0) return;

    await send({
      declined: false,
      guests: all
        .filter((guest) => !isBlankCard(toReplyGuests([guest])[0]))
        .map((guest) => ({
          guestId: guest.guestId,
          firstName: guest.firstName,
          lastName: guest.lastName,
          isPlusOne: guest.isPlusOne,
          dietaryNotes: guest.dietaryNotes || undefined,
          preWedding: guest.attending.preWedding === true,
          wedding: guest.attending.wedding === true,
          brunch: guest.attending.brunch === true,
        })),
    });
  }

  return (
    <RsvpShell
      aside={
        <RsvpIntro
          title={party.displayName}
          subtitle="Tick the days each of you is coming to."
          events={invitedEvents(party)}
        />
      }
    >
      <form onSubmit={onSubmit}>
        <RsvpCard className="mt-0 gap-0 divide-y divide-rule lg:px-10 lg:py-10">
          {drafts.map((guest, index) => (
            <GuestCard
              key={guest.guestId ?? index}
              guest={guest}
              index={index}
              label={guest.guestId && guest.firstName ? "" : `GUEST ${index + 1}`}
              disabled={busy}
              errors={byGuest.get(index) ?? {}}
              onChange={(next) => editDrafts(drafts.map((current, i) => (i === index ? next : current)))}
            />
          ))}
          {plusOne ? (
            <GuestCard
              guest={plusOne}
              index={drafts.length}
              label="PLUS ONE"
              heading="YOUR PLUS ONE"
              disabled={busy}
              errors={byGuest.get(drafts.length) ?? {}}
              onChange={editPlusOne}
              // Named by the couple: like any seat they named, it can be marked not coming but not removed.
              onRemove={plusOne.addedByCouple ? undefined : () => editPlusOne(null)}
            />
          ) : null}
        </RsvpCard>

        {drafts.some((guest) => !guest.guestId) ? (
          <p className="mt-3.5 px-3 text-center font-display text-[15px] leading-[22px] text-faded italic">
            Your invitation is for {party.headCount}. Leave a place blank if no one is taking it.
          </p>
        ) : null}

        {party.plusOneAllowed && !plusOne ? (
          <section className="mt-7 flex flex-col items-center gap-2.5 border-y border-rule px-6 py-6 text-center">
            <CardLabel>YOUR PLUS ONE</CardLabel>
            <p className="font-display text-[17px] leading-6 text-bark">
              You are welcome to bring a guest. Tell us their name and we will set a place.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => editPlusOne(emptyGuest(party.defaultInvitedTo, true))}
              className="mt-1 flex h-10 items-center rounded-full border border-ink px-[22px] font-display text-[16px] text-ink transition-colors hover:bg-ink/5 disabled:opacity-45"
            >
              + Add a plus one
            </button>
          </section>
        ) : null}

        <div className="mt-8 flex flex-col gap-6">
          <LabelledField label="A note for us" optional htmlFor="rsvp-note">
            <textarea
              id="rsvp-note"
              rows={3}
              value={note}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Read by nobody but us."
              className={`${BOX_FIELD_CLASS} resize-y py-3 leading-6`}
            />
          </LabelledField>
          <EmailField id="rsvp-contact-email" value={contactEmail} disabled={busy} onChange={setContactEmail} />
        </div>

        {confirmingDecline ? (
          <p role="alert" className="mt-4 font-display text-[15px] leading-[22px] text-ink">
            {confirmingDecline === "empty" ? "You haven't filled anyone in. " : null}
            {voice(party).checkDecline}
          </p>
        ) : null}

        {general.length > 0 || formError ? (
          <div role="alert" className="mt-4 flex flex-col gap-1">
            {general.map((message) => (
              <p key={message} className="font-display text-[14px] leading-5 text-ink">
                {message}
              </p>
            ))}
            {formError ? <p className="font-display text-[14px] leading-5 text-ink">{formError}</p> : null}
          </div>
        ) : null}

        <div className="mt-8 flex flex-col items-center gap-4">
          <PrimaryButton type="submit" disabled={busy}>
            {busy ? "SENDING" : confirmingDecline ? voice(party).sendDecline : voice(party).send}
          </PrimaryButton>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setIssues([]);
              setConfirmingDecline(confirmingDecline ? null : "asked");
            }}
            className="font-display text-[17px] text-faded italic underline decoration-faded/40 underline-offset-4 hover:text-ink disabled:opacity-45"
          >
            {confirmingDecline ? voice(party).canCome : voice(party).notComing}
          </button>
        </div>
      </form>

      <p className="mt-3.5 text-center font-display text-[15px] leading-[22px] text-faded">
        You can change your reply any time before replies close.
      </p>
    </RsvpShell>
  );
}

/** "I" for an invitation to one person, "we" for anything bigger. */
function voice(party: { headCount: number }) {
  const one = party.headCount === 1;
  return {
    send: one ? "SEND MY REPLY" : "SEND OUR REPLY",
    notComing: one ? "I can't make it" : "We can't make it",
    checkDecline: one ? "So you can't come?" : "So none of you can come?",
    sendDecline: one ? "I CAN'T COME" : "WE CAN'T COME",
    canCome: one ? "Actually, I can come" : "Actually, we can come",
  };
}

/** One address for the whole party, only for those who want their reply emailed to them. */
function EmailField({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <LabelledField label="Email me a copy" optional htmlFor={id} hint="Only if you want your reply sent to you.">
      <input
        id={id}
        type="email"
        autoComplete="email"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        placeholder="you@example.com"
        className={`h-[50px] ${BOX_FIELD_CLASS}`}
      />
    </LabelledField>
  );
}

/* ------------------------------------------------------------- screen three */

function ReplySummary({ data }: { data: RsvpData }) {
  const { party, guests } = data;
  const events = invitedEvents(party);

  return (
    <RsvpCard>
      <CardLabel>YOUR REPLY</CardLabel>
      {RSVP_EVENTS.filter((event) => events.includes(event.key)).map((event, index) => {
        const coming = guests.filter((guest) => guest[event.key] === "yes").map((guest) => guest.firstName);
        return (
          <div key={event.key} className={index === 0 ? "" : "border-t border-[#E7D9C4] pt-3.5"}>
            <div className="flex items-baseline gap-3">
              <p className="grow font-display text-[17px] text-bark">{event.label}</p>
              <p className="w-[104px] text-right font-display text-[14px] text-faded">{EVENT_DATE[event.key]}</p>
            </div>
            <p className={`mt-1 font-display text-[15px] ${coming.length > 0 ? "text-ink" : "text-[#A08C77] italic"}`}>
              {coming.length > 0 ? formatNames(coming) : "Nobody, this time"}
            </p>
          </div>
        );
      })}
    </RsvpCard>
  );
}

function formatNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function Confirmed({ data, emailedTo, onChange }: { data: RsvpData; emailedTo: string; onChange: () => void }) {
  const { party, guests } = data;
  // The sheet's early "no" stands only until the party answers online.
  const declined = party.respondedAt === undefined ? party.earlyDecline : party.declined === true;
  const seatsNamed = guests.filter((guest) => !guest.isPlusOne).length;

  return (
    <RsvpShell>
      <RsvpHeader
        title={declined ? "We will miss you" : "Thank you"}
        subtitle={
          declined ? "You have let us know you cannot make it." : "Your reply is in. We cannot wait to see you."
        }
      />

      {declined ? null : <ReplySummary data={data} />}

      <div className="mt-4 flex flex-col gap-2">
        {emailedTo ? (
          <p className="font-display text-[14px] leading-5 text-faded">
            A copy is on its way to {emailedTo}. Nothing is final; you can change any of this.
          </p>
        ) : null}

        {/* A party may reply for some seats now and the rest later, so a partial
            reply has to say so or it reads as finished. */}
        {!declined && seatsNamed < party.headCount ? (
          <p className="font-display text-[14px] leading-5 text-bark">
            You have told us about {seatsNamed} of your {party.headCount} places. If someone else is coming, add them
            whenever you know.
          </p>
        ) : null}
      </div>

      <div className="mt-5">
        <OutlineButton onClick={onChange}>
          {declined ? voice(party).canCome.toUpperCase() : "CHANGE OUR REPLY"}
        </OutlineButton>
      </div>

      <div className="mt-8 flex flex-col items-center gap-2.5 text-center">
        <span className="h-px w-13 bg-rule" />
        <p className="font-display text-[14px] leading-5 text-faded italic">
          The schedule, travel, where to stay and things to do in Lebanon are all on{" "}
          <Link to="/" hash="schedule" className="text-ink not-italic underline decoration-amber underline-offset-4">
            our home page
          </Link>
          .
        </p>
      </div>
    </RsvpShell>
  );
}

/* -------------------------------------------------------------- other states */

function ClosedSummary({ data }: { data: RsvpData }) {
  const replied = data.party.respondedAt !== undefined;

  return (
    <RsvpShell>
      <RsvpHeader
        title={data.party.displayName}
        script
        subtitle={
          replied
            ? "Replies have closed. Here is what we have written down."
            : "Replies have closed. Please get in touch with Laura and Lucien directly."
        }
      />
      {replied ? <ReplySummary data={data} /> : null}
    </RsvpShell>
  );
}

function NoEventsYet() {
  return (
    <RsvpShell>
      <RsvpHeader title="Your invitation details are on their way" subtitle="Laura and Lucien will be in touch soon." />
    </RsvpShell>
  );
}

function NotFound() {
  return (
    <RsvpShell>
      <RsvpHeader title="We could not find that invitation" subtitle="The link may be old or incomplete." />
      <div className="mt-7">
        <Link
          to="/rsvp"
          className="flex h-12 w-full items-center justify-center rounded-[3px] bg-ink font-display text-[15px] font-semibold tracking-caps text-paper"
        >
          FIND MY INVITATION
        </Link>
      </div>
    </RsvpShell>
  );
}

function RsvpSkeleton() {
  return (
    <RsvpShell>
      <div className="flex flex-col items-center gap-4" aria-busy>
        <span className="sr-only">Loading your invitation</span>
        <div className="h-[47px] w-[46px] animate-pulse rounded bg-[#E7D9C4]" />
        <div className="h-8 w-52 animate-pulse rounded bg-[#E7D9C4]" />
        <div className="h-4 w-64 animate-pulse rounded bg-[#E7D9C4]" />
      </div>
      <div className="mt-7 h-40 w-full animate-pulse rounded-[4px] bg-[#E7D9C4]/70" />
    </RsvpShell>
  );
}
