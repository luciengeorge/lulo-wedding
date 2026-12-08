import { type CountryCode, parsePhoneNumberFromString } from "libphonenumber-js/max";

export type ParsedPhone = { e164: string; country: CountryCode | undefined };
export type ParsedPhones = { numbers: ParsedPhone[]; unreadable: string[] };

// Direction marks a spreadsheet copy of a contact card leaves around numbers.
const INVISIBLE_MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
const QUOTES = /["'\u201C\u201D\u2018\u2019]/g;
const SPACES_AND_DASHES = /[\s\u2010-\u2015\u2212-]/g;

// Only numbers written with their country code are accepted: guessing one for a
// bare local number would message a stranger.
export function parsePhones(raw: string | undefined): ParsedPhones {
  const result: ParsedPhones = { numbers: [], unreadable: [] };
  if (!raw) return result;

  for (const slot of raw.split(/[,;/\n\r]/)) {
    const visible = slot.replace(INVISIBLE_MARKS, "");
    const cleaned = visible.replace(QUOTES, "").replace(SPACES_AND_DASHES, "").replace(/^\./, "");
    if (!cleaned) continue;

    const phone = cleaned.startsWith("+") ? parsePhoneNumberFromString(cleaned, { extract: false }) : undefined;
    if (!phone?.isValid()) {
      result.unreadable.push(visible.trim());
    } else if (!result.numbers.some((n) => n.e164 === phone.number)) {
      result.numbers.push({ e164: phone.number, country: phone.country });
    }
  }
  return result;
}

export function partyPhones(party: { contactPhone?: string }, guests: readonly { phone?: string }[]): ParsedPhones {
  return parsePhones([party.contactPhone, ...guests.map((guest) => guest.phone)].join("\n"));
}

/** WhatsApp takes a free-text reply only this long after the guest's last message, and only this many characters. */
export const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
export const WHATSAPP_MAX_REPLY = 4096;

/** All of a number that logs may hold, and all /admin shows of one nobody knows. */
export const maskPhone = (e164: string) => `…${e164.slice(-3)}`;
