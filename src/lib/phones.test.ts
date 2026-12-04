import { describe, expect, it } from "vitest";

import { parsePhones, partyPhones } from "./phones";

// Fiction ranges only: Ofcom drama numbers, NANP 555-01xx, ARCEP and ACMA test ranges.
const GB = "+442079460123";
const GB_2 = "+442079460456";
const FR = "+33199001234";
const US = "+12025550123";
const AU = "+61491570156";

const e164s = (raw: string | undefined) => parsePhones(raw).numbers.map((n) => n.e164);

describe("parsePhones", () => {
  it("reads comma-separated numbers behind a sheet's leading apostrophe", () => {
    expect(parsePhones("'+44 20 7946 0123, +33 1 99 00 12 34")).toEqual({
      numbers: [
        { e164: GB, country: "GB" },
        { e164: FR, country: "FR" },
      ],
      unreadable: [],
    });
  });

  it("strips the direction marks a copied contact card leaves behind", () => {
    expect(e164s("‪+44 20 7946 0123‬")).toEqual([GB]);
    expect(e164s("‎+33 1 99 00 12 34‏")).toEqual([FR]);
    expect(e164s("⁦+1 202 555 0123⁩, ⁧+61 491 570 156⁨")).toEqual([US, AU]);
    expect(e164s("‫+44 20 7946 0123‬, ‭+33 1 99 00 12 34‮")).toEqual([GB, FR]);
  });

  it("keeps unreadable text without its direction marks", () => {
    expect(parsePhones("‪020 7946 0123‬").unreadable).toEqual(["020 7946 0123"]);
  });

  it("refuses text around a number rather than dropping it", () => {
    expect(parsePhones("+44 20 7946 0123 (mum)").unreadable).toEqual(["+44 20 7946 0123 (mum)"]);
    expect(parsePhones("+44 20 7946 0123 +33 1 99 00 12 34").numbers).toEqual([]);
  });

  it("ignores spaces, dashes and a missing space after a comma", () => {
    expect(e164s("+1 202-555-0123,+44 20‑7946‒0456")).toEqual([US, GB_2]);
    expect(e164s("+33–1—99−00 12 34")).toEqual([FR]);
  });

  it("drops the empty slot of a cell that starts with a comma", () => {
    expect(parsePhones(", +44 20 7946 0123")).toEqual({ numbers: [{ e164: GB, country: "GB" }], unreadable: [] });
  });

  it("drops a stray leading full stop", () => {
    expect(e164s(".+44 20 7946 0123")).toEqual([GB]);
    expect(e164s(". +33 1 99 00 12 34")).toEqual([FR]);
  });

  it("drops quotes around a number", () => {
    expect(e164s('"+44 20 7946 0123"')).toEqual([GB]);
    expect(e164s("“+33 1 99 00 12 34”, ‘+1 202 555 0123’")).toEqual([FR, US]);
  });

  it("splits on semicolons, slashes and new lines", () => {
    expect(e164s("+44 20 7946 0123; +33 1 99 00 12 34 / +1 202 555 0123\n+61 491 570 156\r\n+44 20 7946 0456")).toEqual(
      [GB, FR, US, AU, GB_2],
    );
  });

  it("never guesses a country code for a number written without one", () => {
    expect(parsePhones("020 7946 0123")).toEqual({ numbers: [], unreadable: ["020 7946 0123"] });
  });

  it("keeps what the sheet says for anything it cannot read", () => {
    expect(parsePhones("'020 7946 0123, call Paul ").unreadable).toEqual(["'020 7946 0123", "call Paul"]);
  });

  it("does not accept a country code on its own", () => {
    expect(parsePhones("+961")).toEqual({ numbers: [], unreadable: ["+961"] });
  });

  it("refuses a number that is possible but not valid", () => {
    expect(parsePhones("+44 7700 900123")).toEqual({ numbers: [], unreadable: ["+44 7700 900123"] });
  });

  it("tells the United States from Canada on +1", () => {
    expect(parsePhones("+1 202-555-0123").numbers).toEqual([{ e164: US, country: "US" }]);
    expect(parsePhones("+1 613-555-0123").numbers).toEqual([{ e164: "+16135550123", country: "CA" }]);
  });

  it("returns nothing for an empty cell", () => {
    const empty = { numbers: [], unreadable: [] };
    expect(parsePhones(undefined)).toEqual(empty);
    expect(parsePhones("")).toEqual(empty);
    expect(parsePhones(" , ")).toEqual(empty);
  });

  it("lists a number written twice in one cell once", () => {
    expect(e164s("+44 20 7946 0123, +442079460123")).toEqual([GB]);
  });
});

describe("partyPhones", () => {
  it("merges the contact phone with every guest's, each number once", () => {
    const phones = partyPhones({ contactPhone: "+44 20 7946 0123, 020 7946 0999" }, [
      { phone: "+442079460123" },
      { phone: "+33 1 99 00 12 34" },
      {},
      { phone: "call Paul" },
    ]);
    expect(phones).toEqual({
      numbers: [
        { e164: GB, country: "GB" },
        { e164: FR, country: "FR" },
      ],
      unreadable: ["020 7946 0999", "call Paul"],
    });
  });

  it("finds a guest's number when the party has no contact phone", () => {
    expect(partyPhones({}, [{ phone: "+1 202 555 0123" }]).numbers).toEqual([{ e164: US, country: "US" }]);
  });
});
