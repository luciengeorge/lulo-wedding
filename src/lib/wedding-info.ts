import { RSVP_EVENTS, type RsvpEventKey } from "@/lib/rsvp-rules";

/**
 * Everything the home page tells guests, in one place.
 *
 * Most of it comes from the planner's brief. `null` means "not confirmed yet":
 * the page draws an honest placeholder for it, never an invented value, so
 * filling a detail in later is a one-line change here and nothing else.
 *
 * Anything that belongs to one event (its venue, a shuttle, an FAQ answer only
 * brunch guests need) goes in wedding-details.server.ts instead, tagged.
 */

/**
 * Which events a detail belongs to. Untagged, or tagged with the wedding, means
 * every guest past the password sees it. Tagged only with the pre-wedding or the
 * brunch, it is for parties invited to one of those, and lives in
 * wedding-details.server.ts so it is never sent to anyone else.
 */
export type Tagged = { events?: readonly RsvpEventKey[] };

export function isPublic(item: Tagged): boolean {
  return !item.events?.length || item.events.includes("wedding");
}

export function visibleTo(item: Tagged, invited: readonly RsvpEventKey[]): boolean {
  return isPublic(item) || (item.events ?? []).some((event) => invited.includes(event));
}

/**
 * A tagged detail as the page gets it: the tag swapped for a label such as
 * "Brunch", or null when it is for everyone. The page never needs the rule.
 */
export type Shown<T extends Tagged> = Omit<T, "events"> & { onlyFor: string | null };

const LABEL = Object.fromEntries(RSVP_EVENTS.map((event) => [event.key, event.label])) as Record<RsvpEventKey, string>;
const and = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** The items a party invited to `invited` may see, labelled. */
export function showTo<T extends Tagged>(items: readonly T[], invited: readonly RsvpEventKey[]): Shown<T>[] {
  return items
    .filter((item) => visibleTo(item, invited))
    .map(({ events, ...rest }) => ({
      ...rest,
      onlyFor: isPublic({ events }) ? null : and.format((events ?? []).map((event) => LABEL[event])),
    }));
}

export type FaqBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; items: readonly string[] }
  | { type: "taxi" };

export type Faq = Tagged & { question: string; answer: readonly FaqBlock[] };

/** A block in the Travel section. `pending` draws the text as not confirmed yet. */
export type TravelNote = Tagged & { title: string; text: string; pending?: boolean };

/** One event on the schedule. The events themselves are in wedding-details.server.ts, kept off the client. */
export type WeddingEvent = {
  key: RsvpEventKey;
  name: string;
  /** Day of the month, July 2027. */
  day: number;
  weekday: string;
  /** The town, when known before the venue is. */
  area: string | null;
  venue: string | null;
  time: string | null;
  dress: string | null;
  shuttle: { from: string; time: string | null } | null;
  /** What only this day's guests need: grass underfoot, the swim, the late finish. */
  goodToKnow: string | null;
  /** Offer an add-to-calendar link. */
  calendar: boolean;
};

export const TAXI = {
  name: "Snow Taxi",
  numbers: ["+961 3 583 068", "+961 3 065 131", "+961 76 583 068"],
} as const;

/**
 * The InterContinental's group rates, from the hotel's proposal of 13 November
 * 2026. Dollars per room per night; the wedding night costs more than the rest.
 */
export const ROOM_BLOCK = {
  hotel: "InterContinental Mzaar",
  rooms: [
    {
      name: "Classic Room",
      detail: "Queen or king, with a balcony or on the top floor",
      weddingNight: 190,
      otherNights: 120,
    },
    { name: "Premium Room", detail: "Some with a view", weddingNight: 260, otherNights: 155 },
    { name: "Junior Suite", detail: "Or a Premium Room with a sofa bed", weddingNight: 340, otherNights: 170 },
  ],
  terms: "Rates are per room per night, room only, plus 11% VAT. Breakfast is $15 per person per night.",
  /** How guests book the rate: a link, a code, or who to email. */
  booking: null as { label: string; href: string } | null,
};

export type Hotel = {
  name: string;
  location: string;
  text: string;
  href: string;
  phone?: string;
  email?: string;
};

/** Other hotels, a short drive from the InterContinental, where the wedding is. */
export const NEARBY_HOTELS: readonly Hotel[] = [
  {
    name: "Eleven Hotel",
    location: "Next door",
    text: "A small lodge of eleven rooms and suites in Ouyoun El Simane, a short walk from the InterContinental.",
    href: "https://www.booking.com/hotel/lb/eleven.html",
  },
  {
    name: "Terrebrune Hotel",
    location: "About 2 km",
    text: "A four-star hotel on the Faqra road, with an outdoor pool, a sauna and a restaurant.",
    href: "https://www.booking.com/hotel/lb/terrebrune.html",
  },
  {
    name: "Oakridge Hotel & Spa",
    location: "About 4 km",
    text: "A five-star hotel in Faqra, opened in 2020, with a spa and indoor and outdoor pools.",
    href: "https://www.booking.com/hotel/lb/oakridge-and-spa.html",
  },
];

export const BEIRUT_HOTELS: readonly Hotel[] = [
  {
    name: "Albergo",
    location: "Achrafieh",
    text: "A quiet hotel with a leafy courtyard and a rooftop pool overlooking Beirut.",
    href: "https://www.albergobeirut.com/",
    phone: "+961 1 339 797",
    email: "info@albergobeirut.com",
  },
  {
    name: "Arthaus Beirut",
    location: "Gemmayzeh",
    text: "A boutique hotel with the remains of a Roman villa in its garden.",
    href: "https://arthaus.international/your-stay/beirut/",
    email: "info@arthaus.international",
  },
  {
    name: "voco Beirut Central District",
    location: "Zaitunay Bay",
    text: "A short walk from the Corniche, with one- and two-bedroom suites for families or friends.",
    href: "https://www.ihg.com/voco/hotels/us/en/beirut/beydt/hoteldetail",
    phone: "+961 1 366 660",
  },
  {
    name: "Beit Tamanna",
    location: "Gemmayzeh",
    text: "An eight-room guesthouse where each stay helps grant a wish for a child.",
    href: "https://www.beittamanna.com/rooms.html",
    phone: "+961 76 703 719",
    email: "reservations@beittamanna.com",
  },
];

export const PLACES: readonly { name: string; kind: string; text: string }[] = [
  {
    name: "Tour of Beirut",
    kind: "The city",
    text: "Explore the churches and mosques in downtown, including Saint George for its fascinating ruins and the exquisite Mohammad Al-Amin Mosque. Take a leisurely stroll through the charming districts of Gemmayzeh and Mar Mikhael. Don't miss the chance to visit the National Museum of Lebanon, Sursock Museum and the MIM Museum.",
  },
  {
    name: "Batroun",
    kind: "The coast",
    text: "Batroun is a coastal city in northern Lebanon and one of the oldest continuously inhabited cities in the world. Batroun is known for some of its popular attractions, which include: Ixsir · Bolero · Almaza Bay · Lumi Beach House · Phoenician Wall and more.",
  },
  {
    name: "Cedars of God",
    kind: "The mountain",
    text: "The Cedars of God, located in the Kadisha Valley of Bsharre, Lebanon, are one of the last vestiges of the extensive forests of the Lebanon cedar that thrived across Mount Lebanon in antiquity.",
  },
  {
    name: "Byblos",
    kind: "The old port",
    text: "Byblos, known locally as Jbeil, is a UNESCO World Heritage Site with thousands of years of history. Wander through the old souk, visit the Crusader castle and end the day by the old fishing harbour.",
  },
  {
    name: "Jeita Grotto",
    kind: "The caves",
    text: "About 20 km north of Beirut, the Jeita Grotto is a pair of limestone caves on two levels. The upper gallery is visited on foot and the lower one by boat, along an underground river.",
  },
  {
    name: "Harissa",
    kind: "The cable car",
    text: "Take the Téléphérique cable car from the seafront in Jounieh up to Harissa, a ride of about nine minutes over the bay. At the top stands the statue of Our Lady of Lebanon, with views along the coast.",
  },
];

export const WINERIES: readonly { name: string; town: string }[] = [
  { name: "Château Ksara", town: "Ksara" },
  { name: "Ixsir Winery", town: "Batroun" },
  { name: "Sept Winery", town: "Nahleh" },
  { name: "Atibaia Winery", town: "Smar Jbeil" },
];

/**
 * Two ways to give, because not everyone can send money abroad. `detail` is the
 * account or the shop, null until the couple have it.
 */
export const REGISTRY: readonly { title: string; text: string; detail: string | null }[] = [
  { title: "From abroad", text: "A bank transfer.", detail: null },
  { title: "In Lebanon", text: "A gift list at a local shop.", detail: null },
];

/** The planner's advice for guests landing in Beirut: one safe app, with a code for the wedding. */
export const AIRPORT_TAXI = { name: "Allo Taxi", code: null as string | null };

/** Day tours, for guests making a trip of it. `contact` is null until the planner sends it. */
export const TOURS = { contact: null as string | null };

/** `tel:` wants no spaces. */
export function telHref(number: string) {
  return `tel:${number.replace(/\s+/g, "")}`;
}
