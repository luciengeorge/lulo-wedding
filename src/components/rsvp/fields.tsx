import type { ReactNode } from "react";

/**
 * The form controls, in the wedding's own typography rather than the admin's.
 *
 * Text is 16px+ so iOS does not zoom the viewport on focus. Almost every guest
 * arrives on a phone from WhatsApp, and a form that jumps when you tap it reads
 * as broken.
 */

/** A boxed field, for what sits outside the reply card. */
export const BOX_FIELD_CLASS =
  "w-full rounded-[2px] border border-[#E2D3BC] bg-[#FFFCF7] px-3.5 font-display text-[17px] text-bark outline-none placeholder:text-[#B0A091] focus-visible:border-ink/50 focus-visible:ring-2 focus-visible:ring-ink/15 disabled:opacity-60";

/** A line to write on, for what sits inside the reply card. */
export const LINE_FIELD_CLASS =
  "w-full rounded-none border-b border-[#CDB89C] bg-transparent px-0 font-display text-[18px] text-bark outline-none transition-colors placeholder:text-[#B0A091] focus-visible:border-ink disabled:opacity-60 aria-invalid:border-ink";
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  autoComplete,
  invalid,
  disabled,
  id,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "email";
  autoComplete?: string;
  invalid?: boolean;
  disabled?: boolean;
  id: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 basis-0 flex-col">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder ?? label}
        autoComplete={autoComplete}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        onChange={(event) => onChange(event.target.value)}
        className={`h-11 ${LINE_FIELD_CLASS}`}
      />
    </div>
  );
}

/** A labelled field with room for a hint underneath, for the full-width inputs. */
export function LabelledField({
  label,
  optional,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  optional?: boolean;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={htmlFor}
        className="font-display text-[12px] leading-4 font-semibold tracking-[0.22em] text-faded uppercase"
      >
        {label}
        {optional ? (
          <>
            {" "}
            <span className="text-[14px] font-normal tracking-normal normal-case italic">(optional)</span>
          </>
        ) : null}
      </label>
      {children}
      {error ? (
        <p role="alert" className="font-display text-[14px] leading-5 text-ink">
          {error}
        </p>
      ) : hint ? (
        <p className="font-display text-[14px] leading-5 text-faded">{hint}</p>
      ) : null}
    </div>
  );
}

export function FieldError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="font-display text-[14px] leading-5 text-ink">
      {children}
    </p>
  );
}

export function PrimaryButton({
  children,
  onClick,
  type = "button",
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
  disabled?: boolean;
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 w-full items-center justify-center rounded-[3px] bg-ink font-display text-[16px] font-semibold tracking-[0.18em] text-paper transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
    >
      {children}
    </button>
  );
}

export function OutlineButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-14 w-full items-center justify-center rounded-[3px] border border-ink font-display text-[15px] font-semibold tracking-[0.14em] text-ink transition-colors hover:bg-ink/5 disabled:cursor-not-allowed disabled:opacity-45"
    >
      {children}
    </button>
  );
}

/** The quiet way back. Always present, so no screen is a dead end. */
export function QuietLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="font-display text-[14px] leading-5 text-ink italic underline underline-offset-4"
    >
      {children}
    </button>
  );
}
