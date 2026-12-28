import z from "zod";

export const GIFT_SLOTS = { revolut: "Revolut", france: "French bank" } as const;
export type GiftSlot = keyof typeof GIFT_SLOTS;

const compact = z
  .string()
  .max(80)
  .transform((value) => value.replace(/\s/g, "").toUpperCase());
const label = z
  .string()
  .trim()
  .min(1, "Required")
  .regex(/^[^\p{Cc}\p{Cf}]+$/u, "Use plain text");

export const GiftAccountSchema = z.object({
  bank: label.max(60),
  currency: z.string().trim().toUpperCase().pipe(z.currencyCode("Enter a currency code such as EUR")),
  holder: label.max(150),
  iban: compact.pipe(z.iban("Check the IBAN against your bank statement")),
  bic: compact.pipe(
    z.string().regex(/^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/, "Enter an 8 or 11 character BIC"),
  ),
});

export type GiftAccount = z.infer<typeof GiftAccountSchema>;

export function displayIban(iban: string) {
  return iban.replace(/(.{4})(?=.)/g, "$1 ");
}
