import * as Sentry from "@sentry/tanstackstart-react";
import { createServerFn } from "@tanstack/react-start";
import z from "zod";

import type { Faq, Shown, TravelNote, WeddingEvent } from "@/lib/wedding-info";

import { api } from "@/../convex/_generated/api";
import { albumConfigured } from "@/lib/album.server";
import { fetchAuthQuery, guestClient } from "@/lib/auth-server";
import { getAdminSession } from "@/lib/functions/admin-session";
import { STRANGER_LET_IN, useGuestSession } from "@/lib/guest-session.server";
import { type EventFlags, invitedNames, RSVP_EVENTS } from "@/lib/rsvp-rules";
import { scenesFor } from "@/lib/story-scenes.server";
import { FAQS, storyFor, TRAVEL_NOTES, WEDDING_EVENTS } from "@/lib/wedding-details.server";
import { showTo } from "@/lib/wedding-info";

/** One row on the home page's schedule. `for` names who it is for when that is not the whole party. */
export type ScheduleEvent = WeddingEvent & { for: string[] };

export type ShownFaq = Shown<Faq>;
export type ShownTravelNote = Shown<TravelNote>;

type Invitation = {
  displayName: string;
  headCount: number;
  invitedTo: EventFlags;
  defaultInvitedTo: EventFlags;
  guests: { firstName: string; isPlusOne: boolean; invitedTo: EventFlags }[];
};

const HomeContentSchema = z.object({
  as: z.string().max(64).optional(),
  testToken: z.string().trim().min(1).max(64).optional(),
});

/**
 * Everything on the home page that depends on who is looking.
 *
 * The pre-wedding and brunch are for some guests only, so a party is sent just
 * its own events and the details tagged with them; the rest never leave the
 * server. Every guest past the name search is a known party. The couple,
 * signed in as admins, see every event and every detail.
 *
 * `as` is the couple's preview: a party id, honoured only for a signed-in admin
 * (Convex checks), and otherwise ignored.
 */
export const getHomeContent = createServerFn({ method: "GET" })
  .validator(HomeContentSchema)
  .handler(async ({ data }) => {
    return Sentry.startSpan({ name: "getHomeContent" }, async () => {
      // Checked before the guest cookie: a couple who once picked a party on this
      // device still get the whole page.
      const signedIn = (await getAdminSession()).status === "ok";
      const admin = signedIn && !data.testToken;
      const preview = admin && data.as ? await previewOf(data.as) : null;
      let invitation = preview;
      let rsvpToken = data.testToken;
      if (data.testToken) {
        // Test the party's view without changing who this device belongs to.
        invitation = await invitationFor(data.testToken);
        if (!invitation) return null;
      } else if (!admin) {
        const session = await useGuestSession();
        if (!session.data.token) return null;
        rsvpToken = session.data.token;
        invitation = await invitationFor(rsvpToken);
        if (!invitation) {
          await session.update(STRANGER_LET_IN);
          return null;
        }
      }

      const keys = RSVP_EVENTS.map((event) => event.key).filter((key) =>
        invitation ? invitation.invitedTo[key] : admin,
      );
      // A party with nothing attached yet still gets the wedding day rather than an empty list.
      const events =
        keys.length > 0
          ? keys.map((key) => scheduleEvent(key, invitation ? invitedNames(invitation, invitation.guests, key) : []))
          : [scheduleEvent("wedding", [])];

      const story = storyFor(keys);
      return {
        isAdmin: admin,
        // A second tab can change the cookie before this guest clicks RSVP.
        rsvp: rsvpToken ? { token: rsvpToken, test: !!data.testToken } : null,
        guest: admin ? null : (invitation?.displayName ?? null),
        preview: preview?.displayName ?? null,
        showAlbum: (!data.testToken || signedIn) && albumConfigured(),
        showRegistry: !data.testToken || signedIn,
        events,
        faqs: showTo(FAQS, keys),
        travelNotes: showTo(TRAVEL_NOTES, keys),
        // The hero's story follows the guest's own days, and its lines go with it.
        story: { ...story, scenes: scenesFor(story.acts) },
      };
    });
  });

function scheduleEvent(key: ScheduleEvent["key"], names: string[]): ScheduleEvent {
  const event = WEDDING_EVENTS.find((candidate) => candidate.key === key);
  if (!event) throw new Error(`No details for the ${key} event`);
  return { ...event, for: names };
}

async function previewOf(partyId: string): Promise<Invitation | null> {
  return await fetchAuthQuery(api.admin.previewInvitation, { partyId }).catch(() => null);
}

async function invitationFor(token: string): Promise<Invitation | null> {
  // This lookup also checks access. Only a confirmed missing party clears the cookie.
  const result = await guestClient().query(api.rsvp.getByToken, { token });
  if (!result) return null;

  const { party, guests } = result;
  return {
    displayName: party.displayName,
    headCount: party.headCount,
    invitedTo: {
      preWedding: party.invitedToPreWedding,
      wedding: party.invitedToWedding,
      brunch: party.invitedToBrunch,
    },
    defaultInvitedTo: party.defaultInvitedTo,
    guests,
  };
}
