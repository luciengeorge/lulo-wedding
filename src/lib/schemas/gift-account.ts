import z from "zod";

const compact = z
  .string()
  .max(80)
  .transform((value) => value.replace(/\s/g, "").toUpperCase());
const label = z
  .string()
  .trim()
  .min(1, "Required")
  .regex(/^[^\p{Cc}\p{Cf}]+$/u, "Use plain text");

export const GiftCurrencySchema = z.string().trim().toUpperCase().pipe(z.currencyCode("Choose a currency"));

export const GiftAccountSchema = z
  .object({
    bank: label.max(60),
    currency: GiftCurrencySchema,
    holder: label.max(150),
    iban: compact.pipe(z.iban("Check the IBAN against your bank statement")),
    bic: compact.pipe(
      z.string().regex(/^[A-Z0-9]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/, "Enter an 8 or 11 character BIC"),
    ),
    sortCode: z
      .string()
      .max(30)
      .transform((value) => value.replace(/[\s-]/g, "") || undefined)
      .optional(),
    accountNumber: z
      .string()
      .max(30)
      .transform((value) => value.replace(/\s/g, "") || undefined)
      .optional(),
  })
  .superRefine(({ currency, sortCode, accountNumber }, ctx) => {
    if (!sortCode && !accountNumber) return;
    if (currency !== "GBP") {
      ctx.addIssue({ path: ["currency"], code: "custom", message: "UK transfer details are for GBP only" });
    }
    if (!/^\d{6}$/.test(sortCode ?? "")) {
      ctx.addIssue({ path: ["sortCode"], code: "custom", message: "Enter the 6-digit sort code" });
    }
    if (!/^\d{8}$/.test(accountNumber ?? "")) {
      ctx.addIssue({ path: ["accountNumber"], code: "custom", message: "Enter the 8-digit account number" });
    }
  });

export type GiftAccount = z.infer<typeof GiftAccountSchema>;

export function displayIban(iban: string) {
  return iban
    .replace(/\s/g, "")
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, "$1 ");
}

export function displaySortCode(value: string) {
  return value.replace(/[\s-]/g, "").replace(/(\d{2})(?=\d)/g, "$1-");
}
