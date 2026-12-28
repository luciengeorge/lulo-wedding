import type { FunctionReturnType } from "convex/server";

import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { toast } from "sonner";

import { api } from "@/../convex/_generated/api";
import { AdminSelect } from "@/components/admin/admin-select";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  displayIban,
  displaySortCode,
  type GiftAccount,
  GiftAccountSchema,
  GiftCurrencySchema,
} from "@/lib/schemas/gift-account";

type Published = FunctionReturnType<typeof api.admin.giftAccounts>[number];

export function GiftRegistry() {
  const allowed = useQuery(api.admin.giftEditor, {});
  const [open, setOpen] = useState(false);
  if (!allowed) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        Gift registry
      </Button>
      <DialogContent className="ph-no-capture sentry-block max-h-[90svh] overflow-y-auto sm:max-w-lg">
        {open ? <Accounts /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Accounts() {
  const accounts = useQuery(api.admin.giftAccounts, {});
  // Keep the original version through review so a change in another tab triggers the save conflict.
  const [editing, setEditing] = useState<{ slot: string; current?: Published } | null>(null);

  if (editing) {
    return <Editor {...editing} back={() => setEditing(null)} />;
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>Gift registry</DialogTitle>
        <DialogDescription>
          Only you can change these accounts. Guests can see each one as soon as you publish it.
        </DialogDescription>
      </DialogHeader>
      {accounts ? (
        <>
          <div className="divide-y">
            {accounts.map((account) => {
              const { id, slot, details } = account;
              return (
                <div key={id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-medium">{details.bank}</p>
                    <p className="text-sm text-muted-foreground">
                      {details.currency} · IBAN ending in {details.iban.slice(-4)}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing({ slot, current: account })}
                    aria-label={`Edit ${details.bank} ${details.currency} ending in ${details.iban.slice(-4)}`}
                  >
                    Edit
                  </Button>
                </div>
              );
            })}
          </div>
          <Button onClick={() => setEditing({ slot: crypto.randomUUID() })}>Add account</Button>
        </>
      ) : (
        <p role="status">Loading accounts…</p>
      )}
    </>
  );
}

// Validate the full input. Truncating a paste can turn it into a different valid code.
const fields = [
  ["bank", "Bank name"],
  ["currency", "Currency"],
  ["holder", "Account holder as shown by the bank"],
  ["iban", "IBAN"],
  ["bic", "BIC / SWIFT"],
  ["sortCode", "Sort code"],
  ["accountNumber", "Account number"],
] as const;

const currencyNames = new Intl.DisplayNames("en", { type: "currency" });
const currencies = [...new Set(["EUR", "GBP", "USD", ...(Intl.supportedValuesOf?.("currency") ?? [])])]
  .filter((code) => GiftCurrencySchema.safeParse(code).success)
  .map((value) => ({
    value,
    label: `${value} · ${currencyNames.of(value)}`,
  }));

function formatted(name: keyof GiftAccount, value: string) {
  if (name === "iban") return displayIban(value);
  if (name === "sortCode") return displaySortCode(value);
  return value;
}

function Editor({ slot, current, back }: { slot: string; current?: Published; back: () => void }) {
  const save = useMutation(api.admin.saveGiftAccount);
  const [review, setReview] = useState<GiftAccount | null | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const defaults: GiftAccount = current
    ? {
        ...current.details,
        iban: displayIban(current.details.iban),
        sortCode: displaySortCode(current.details.sortCode ?? ""),
      }
    : { bank: "", currency: "EUR", holder: "", iban: "", bic: "" };
  const options = currencies.some(({ value }) => value === defaults.currency)
    ? currencies
    : [...currencies, { value: defaults.currency, label: defaults.currency }];
  const form = useForm({
    defaultValues: defaults,
    validators: { onSubmit: GiftAccountSchema },
    onSubmit: ({ value }) => setReview(GiftAccountSchema.parse(value)),
  });

  async function publish(details: GiftAccount | null) {
    setSaving(true);
    setError(undefined);
    try {
      await save({ slot, previous: current?.id ?? null, details });
      toast.success(details ? "Account published" : "Account removed");
      back();
    } catch (cause) {
      setError(cause instanceof ConvexError ? String(cause.data) : "Could not save this account. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  if (review !== undefined) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{review ? "Review bank details" : "Remove this account?"}</DialogTitle>
          <DialogDescription>
            {review
              ? "Check these details against your bank statement. Guests will see them immediately."
              : `Guests will no longer see ${current?.details.bank} (${current?.details.currency}) ending in ${current?.details.iban.slice(-4)}.`}
          </DialogDescription>
        </DialogHeader>
        {review ? (
          <dl className="flex flex-col gap-3">
            {fields
              .filter(([name]) => review[name])
              .map(([name, label]) => (
                <div key={name}>
                  <dt className="text-xs text-muted-foreground">{label}</dt>
                  <dd className="font-medium wrap-anywhere">{formatted(name, review[name] ?? "")}</dd>
                </div>
              ))}
          </dl>
        ) : null}
        {error ? <FieldError>{error}</FieldError> : null}
        <DialogFooter>
          <Button
            variant="outline"
            disabled={saving}
            onClick={() => {
              setError(undefined);
              setReview(undefined);
            }}
          >
            Back
          </Button>
          <Button variant={review ? "default" : "destructive"} disabled={saving} onClick={() => void publish(review)}>
            {review ? "Publish account" : "Confirm removal"}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{current ? "Edit account" : "Add account"}</DialogTitle>
        <DialogDescription>Use the bank details for the currency guests will send.</DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-col gap-5"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          void form.handleSubmit();
        }}
      >
        <FieldGroup className="gap-4">
          <form.Subscribe selector={(state) => state.values.currency}>
            {(currency) =>
              fields.map(([name, label]) => {
                const local = name === "sortCode" || name === "accountNumber";
                if (local && currency !== "GBP") return null;
                return (
                  <form.Field key={name} name={name}>
                    {(field) => (
                      <Field className="gap-1.5">
                        {name === "sortCode" ? (
                          <p className="mb-1 text-sm text-muted-foreground">
                            For UK transfers, enter both fields or leave both blank.
                          </p>
                        ) : null}
                        <FieldLabel htmlFor={name}>{label}</FieldLabel>
                        {name === "currency" ? (
                          <AdminSelect
                            id={name}
                            className="w-full text-sm"
                            value={currency}
                            options={options}
                            onChange={(next) => {
                              if (next !== "GBP") {
                                form.setFieldValue("sortCode", "");
                                form.setFieldValue("accountNumber", "");
                              }
                              field.handleChange(next);
                            }}
                          />
                        ) : (
                          <Input
                            id={name}
                            name={name}
                            value={field.state.value ?? ""}
                            inputMode={local ? "numeric" : "text"}
                            spellCheck={false}
                            aria-invalid={!field.state.meta.isValid}
                            onBlur={(event) => {
                              const value = formatted(name, event.target.value);
                              if (value !== field.state.value) field.handleChange(value);
                              field.handleBlur();
                            }}
                            onChange={(event) => {
                              const { value, selectionStart } = event.target;
                              field.handleChange(selectionStart === value.length ? formatted(name, value) : value);
                            }}
                          />
                        )}
                        {field.state.meta.isValid ? null : <FieldError errors={field.state.meta.errors} />}
                      </Field>
                    )}
                  </form.Field>
                );
              })
            }
          </form.Subscribe>
        </FieldGroup>
        <DialogFooter>
          {current ? (
            <Button
              type="button"
              className="text-destructive sm:mr-auto"
              variant="ghost"
              onClick={() => setReview(null)}
            >
              Remove
            </Button>
          ) : null}
          <Button type="button" variant="outline" onClick={back}>
            Cancel
          </Button>
          <Button type="submit">Review details</Button>
        </DialogFooter>
      </form>
    </>
  );
}
