import type { FunctionReturnType } from "convex/server";

import { useForm } from "@tanstack/react-form";
import { useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useState } from "react";
import { toast } from "sonner";

import { api } from "@/../convex/_generated/api";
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
  GIFT_SLOTS,
  type GiftAccount,
  GiftAccountSchema,
  type GiftSlot,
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
  const [editing, setEditing] = useState<{ slot: GiftSlot; current?: Published } | null>(null);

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
        <div className="divide-y">
          {(Object.keys(GIFT_SLOTS) as GiftSlot[]).map((key) => {
            const account = accounts.find((item) => item.slot === key);
            return (
              <div key={key} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">{account?.details.bank ?? GIFT_SLOTS[key]}</p>
                  <p className="text-muted-foreground">
                    {account
                      ? `${account.details.currency} · IBAN ending in ${account.details.iban.slice(-4)}`
                      : "Not published"}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setEditing({ slot: key, current: account })}
                  aria-label={`${account ? "Edit" : "Add"} ${account?.details.bank ?? GIFT_SLOTS[key]}`}
                >
                  {account ? "Edit" : "Add"}
                </Button>
              </div>
            );
          })}
        </div>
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
] as const;

function Editor({ slot, current, back }: { slot: GiftSlot; current?: Published; back: () => void }) {
  const save = useMutation(api.admin.saveGiftAccount);
  const [review, setReview] = useState<GiftAccount | null | undefined>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const form = useForm({
    defaultValues: current?.details ?? {
      bank: slot === "revolut" ? "Revolut" : "",
      currency: "EUR",
      holder: "",
      iban: "",
      bic: "",
    },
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
              : `Guests will no longer see ${current?.details.bank} ending in ${current?.details.iban.slice(-4)}.`}
          </DialogDescription>
        </DialogHeader>
        {review ? (
          <dl className="flex flex-col gap-3">
            {fields.map(([name, label]) => (
              <div key={name}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="font-medium wrap-anywhere">
                  {name === "iban" ? displayIban(review.iban) : review[name]}
                </dd>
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
        <DialogTitle>{GIFT_SLOTS[slot]}</DialogTitle>
        <DialogDescription>Enter only the details guests need for a bank transfer.</DialogDescription>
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
          {fields.map(([name, label]) => (
            <form.Field key={name} name={name}>
              {(field) => (
                <Field className="gap-1.5">
                  <FieldLabel htmlFor={name}>{label}</FieldLabel>
                  <Input
                    id={name}
                    name={name}
                    value={field.state.value}
                    spellCheck={false}
                    aria-invalid={!field.state.meta.isValid}
                    onBlur={field.handleBlur}
                    onChange={(event) => field.handleChange(event.target.value)}
                  />
                  {field.state.meta.isValid ? null : <FieldError errors={field.state.meta.errors} />}
                </Field>
              )}
            </form.Field>
          ))}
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
