import { type CountryCode, parsePhoneNumberFromString } from "libphonenumber-js/max";

export type ParsedPhone = { e164: string; country: CountryCode | undefined };
export type ParsedPhones = { numbers: ParsedPhone[]; unreadable: string[] };

// Direction marks a spreadsheet copy of a contact card leaves around numbers.
const INVISIBLE_MARKS = /[‎‏‪-‮⁦-⁩]/g;
const QUOTES = /["'“”‘’]/g;
const SPACES_AND_DASHES = /[\s‐-―−-]/g;

/**
 * Reads a sheet's phone cell into WhatsApp-ready E.164 numbers. Only numbers
 * written with their country code are accepted: guessing one for a bare local
 * number would message a stranger. Everything else comes back as written, so the
 * couple can fix the sheet.
 */
export function parsePhones(raw: string | undefined): ParsedPhones {
  const result: ParsedPhones = { numbers: [], unreadable: [] };
  if (!raw) return result;

  for (const slot of raw.split(/[,;/\n\r]/)) {
    const visible = slot.replace(INVISIBLE_MARKS, "");
    const cleaned = visible.replace(QUOTES, "").replace(SPACES_AND_DASHES, "").replace(/^\./, "");
    if (!cleaned) continue;

    const phone = cleaned.startsWith("+") ? parsePhoneNumberFromString(cleaned) : undefined;
    if (!phone?.isValid()) {
      result.unreadable.push(visible.trim());
    } else if (!result.numbers.some((n) => n.e164 === phone.number)) {
      result.numbers.push({ e164: phone.number, country: phone.country });
    }
  }
  return result;
}

/** Every number a party can be reached on: its contact phone, then each guest's. */
export function partyPhones(party: { contactPhone?: string }, guests: readonly { phone?: string }[]): ParsedPhones {
  const result: ParsedPhones = { numbers: [], unreadable: [] };
  for (const raw of [party.contactPhone, ...guests.map((guest) => guest.phone)]) {
    const { numbers, unreadable } = parsePhones(raw);
    for (const number of numbers) {
      if (!result.numbers.some((n) => n.e164 === number.e164)) result.numbers.push(number);
    }
    result.unreadable.push(...unreadable);
  }
  return result;
}
