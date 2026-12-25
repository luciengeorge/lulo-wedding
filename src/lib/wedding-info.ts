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

export const BEIRUT_GUIDE = [
  {
    title: "Lebanese restaurants",
    category: "restaurant",
    venues: [
      "Em Sherif Café",
      "Em Sherif Deli",
      "Liza",
      "Beit Kanz",
      "Abdel Wahab",
      "Kun",
      "Maryool",
      "Jnaynet el Khawaja",
      "Babel (Zaitunay Bay)",
    ],
  },
  {
    title: "International restaurants",
    category: "restaurant",
    venues: [
      "Albergo",
      "Arthaus Beirut",
      "Casablanca",
      "Mayrig",
      "Le Sushi Bar",
      "Odette’s Taqueria",
      "Centrale",
      "Marly’s",
      "Meat the Fish",
      "Uni Izakaya",
      "The Terrible Prince",
      "Le Petit Gris",
      "Superchief",
      "Handow",
      "Ma Ninou",
      "Chubby Fish",
      "One Trick Poney",
    ],
  },
  {
    title: "Coffee",
    category: "café",
    venues: [
      "The Backburner",
      "Base Coffee",
      "US Coffee",
      "Stashh",
      "Kalei Coffee",
      "Salon Beyrouth",
      "SIP",
      "Ministry of Coffee",
    ],
  },
  {
    title: "Drinks",
    category: "bar",
    venues: [
      "Albergo Swim Club",
      "Cyrano",
      "Mii-Yao",
      "Fizz",
      "Standard",
      "House of Butlers",
      "Good Thing",
      "Pacifico",
      "Beihouse",
      "Father & Bun",
      "Limbo",
      "The Malt Gallery",
      "Union Marks",
      "Le Freak",
    ],
  },
] as const;

export const PLACES: readonly { name: string; kind: string; text: string }[] = [
  {
    name: "Downtown Beirut",
    kind: "The city",
    text: "Start at Saint George and the Mohammad Al-Amin Mosque, then wander through Gemmayzeh and Mar Mikhael. For an afternoon indoors, try the Sursock Museum, the National Museum of Lebanon or the MIM Museum.",
  },
  {
    name: "Batroun",
    kind: "The coast",
    text: "Walk along the Phoenician Wall, then spend the afternoon by the sea at Butler’s Beach Club or Lumi Beach House. Other stops we like are Bolero, Almaza Bay and Ixsir Winery.",
  },
  {
    name: "Cedars of God",
    kind: "The mountain",
    text: "Head up to Bsharre in the Kadisha Valley for a walk among the ancient cedars.",
  },
  {
    name: "Byblos",
    kind: "The old port",
    text: "In Byblos, known locally as Jbeil, wander through the old souk and visit the Crusader castle. End the day by the fishing harbour.",
  },
  {
    name: "Jeita Grotto",
    kind: "The caves",
    text: "Explore the upper limestone gallery on foot, then take a boat along the underground river in the lower cave.",
  },
  {
    name: "Harissa",
    kind: "The cable car",
    text: "Ride the Téléphérique from the seafront in Jounieh up to Our Lady of Lebanon for a view over the bay.",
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
