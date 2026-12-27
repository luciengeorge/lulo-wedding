import titleFont from "@fontsource/cormorant-garamond/files/cormorant-garamond-latin-400-normal.woff2?url";
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import { useRef, useState } from "react";
import z from "zod";

import { Monogram } from "@/components/wedding/monogram";
import { enterAs, enterGate, hasPassedGate, isGuestUnlocked } from "@/lib/functions/guest-gate";
import { lookupParty } from "@/lib/functions/rsvp";
import { safeRedirect } from "@/lib/safe-redirect";
import { canonical, seo } from "@/lib/seo";

/**
 * Where to go once they have found themselves. Validated here as well as where
 * the param is written, because this is the side that reads it off the URL and a
 * hand-typed `?redirect=` never went through the writing side at all.
 */
const GateSearchSchema = z.object({
  redirect: z
    .string()
    .optional()
    .catch(undefined)
    .transform((value) => (value === undefined ? undefined : safeRedirect(value))),
});

export const Route = createFileRoute("/enter")({
  validateSearch: GateSearchSchema,
  beforeLoad: async ({ search }) => {
    // A device that already knows its party should never see the search again,
    // and should land on what they were actually trying to open.
    if (await isGuestUnlocked()) throw redirect({ to: search.redirect ?? "/" });
  },
  // A device gives the password once, along with its name; after that, only the name.
  loader: async () => ({ passed: await hasPassedGate() }),
  head: () => ({
    // Same preview as the save-the-date: a guest who is sent the bare link
    // lands here first, and the unfurl should still be the invitation.
    meta: seo({
      description: "Laura and Lucien are getting married on 17 July 2027 in Lebanon.",
      path: "/enter",
    }),
    links: [
      canonical("/enter"),
      { rel: "preload", as: "font", type: "font/woff2", href: titleFont, crossOrigin: "anonymous" },
    ],
  }),
  component: GatePage,
});

/** A search that ran. "locked" never gets this far: it brings the password back. */
type LookupResult = Exclude<Awaited<ReturnType<typeof lookupParty>>, { kind: "locked" }>;
type GateResult = Awaited<ReturnType<typeof enterGate>>;

function wordCount(value: string) {
  return value.trim().split(/\s+/).filter(Boolean).length;
}

function minutes(ms: number) {
  const count = Math.max(1, Math.ceil(ms / 60_000));
  return count === 1 ? "a minute" : `${count} minutes`;
}

/** What to say for a search that did not land on a list of names to pick from. */
export function lookupMessage(result: LookupResult, query: string): string | null {
  if (result.kind === "rateLimited") {
    return `That is a lot of searching. Please take a short break and try again in ${minutes(result.retryAfterMs)}.`;
  }
  if (result.kind === "tooMany") {
    return "A few invitations share that name. Try your full name, as it is written on the invitation.";
  }
  if (result.matches.length > 0) return null;
  // One word is too little to search on, so say what would work rather than
  // suggesting the name is wrong.
  if (wordCount(query) < 2) return "Try your first and last name together.";
  return "We couldn't find that name. Try another spelling, or the name of someone you are coming with.";
}

/** What to say for a password that was not let through. */
export function gateMessage(result: Exclude<GateResult, { ok: true }>): string {
  if (result.reason === "rateLimited") {
    return `That is a lot of tries. Please take a short break and try again in ${minutes(result.retryAfterMs)}.`;
  }
  return "That password does not match. Please check your invitation, or ask Laura or Lucien.";
}

const FIELD_CLASS =
  "h-[54px] w-full rounded-[3px] border border-field bg-[#fffcf7]/75 px-[18px] text-center font-display text-[18px] text-ink outline-none placeholder:text-pending focus-visible:border-ink/50 focus-visible:ring-2 focus-visible:ring-ink/15 short:h-12";
// Faded with a solid tint, not opacity: on a phone the olive branch reaches behind
// the button, and would show through it.
const SUBMIT_CLASS =
  "mt-3.5 h-[54px] w-full rounded-[3px] bg-ink font-label text-[14px] font-medium tracking-caps text-paper transition-[background-color,opacity] hover:opacity-90 disabled:cursor-not-allowed disabled:bg-[color-mix(in_srgb,var(--color-ink)_45%,var(--color-paper))] short:mt-2.5 short:h-12";

/**
 * One form. A device that has never been here gives its name and the password
 * together; once the password is through, only the name is ever asked again.
 */
function GateForm({ letIn }: { letIn: boolean }) {
  const router = useRouter();
  const { redirect: redirectTo } = Route.useSearch();
  const passwordField = useRef<HTMLInputElement>(null);
  const [passed, setPassed] = useState(letIn);
  const [query, setQuery] = useState("");
  const [password, setPassword] = useState("");
  const [searched, setSearched] = useState<{ query: string; result: LookupResult } | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const ready = query.trim() !== "" && (passed || password.trim() !== "");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !ready) return;
    setPending(true);
    setError(null);
    setRefused(null);

    try {
      if (!passed) {
        const gate = await enterGate({ data: { password } });
        if (!gate.ok) {
          setSearched(null);
          setRefused(gateMessage(gate));
          setPending(false);
          return;
        }
        setPassed(true);
        setPassword("");
      }

      const result = await lookupParty({ data: { query } });
      if (result.kind === "locked") {
        setPassed(false);
        setSearched(null);
      } else {
        setSearched({ query, result });
      }
    } catch (cause) {
      console.error("[gate] search failed", cause);
      setSearched(null);
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  }

  async function choose(search: string, choice: number) {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      if (await enterAs({ data: { search, choice } })) {
        await router.navigate({ to: redirectTo ?? "/" });
        return;
      }
      setError("Please search for your name again.");
    } catch (cause) {
      console.error("[gate] enterAs failed", cause);
      setError("Something went wrong. Please try again.");
    }
    setPending(false);
  }

  const message = error ?? refused ?? (searched ? lookupMessage(searched.result, searched.query) : null);
  const found = searched?.result.kind === "matches" ? searched.result : null;
  const matches = found?.matches ?? [];

  return (
    <>
      <form
        onSubmit={onSubmit}
        className="lulo-rise mt-5 flex w-full flex-col items-center short:mt-3"
        style={{ "--rise-delay": "1820ms" } as React.CSSProperties}
      >
        <label htmlFor="guest-name" className="font-display text-[16px] text-bark lg:text-[17px]">
          {passed ? "Please enter your first and last name" : "Please enter your name and password"}
        </label>

        <input
          id="guest-name"
          name="name"
          type="text"
          autoComplete="name"
          autoCapitalize="words"
          enterKeyHint={passed ? "search" : "next"}
          aria-label={passed ? undefined : "First and last name"}
          placeholder={passed ? undefined : "First and last name"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // Return on the name goes on to the password, as it would on any form with two fields.
            if (e.key !== "Enter" || passed || password.trim() !== "") return;
            e.preventDefault();
            passwordField.current?.focus();
          }}
          aria-describedby="gate-status"
          className={`${FIELD_CLASS} mt-6 short:mt-3`}
        />

        {/* Every guest shares it and it is not a login. A browser may still offer to
            save it: they do not listen to `off` on a password field. */}
        {passed ? null : (
          <input
            ref={passwordField}
            id="guest-password"
            name="invitation-password"
            type="password"
            autoComplete="off"
            enterKeyHint="go"
            aria-label="Password from your invitation"
            placeholder="Password from your invitation"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={refused ? true : undefined}
            aria-describedby="gate-status"
            className={`${FIELD_CLASS} mt-2.5 tracking-[0.16em] placeholder:tracking-normal aria-invalid:border-ink short:mt-2`}
          />
        )}

        <button type="submit" disabled={pending || !ready} className={SUBMIT_CLASS}>
          {pending ? "ONE MOMENT" : "FIND MY INVITATION"}
        </button>
      </form>

      {/* Polite, so a screen reader hears the outcome without losing its place. */}
      <div id="gate-status" role="status" aria-live="polite" className="mt-4 flex w-full flex-col gap-3">
        {message ? <p className="font-display text-[15px] leading-[22px] text-ink">{message}</p> : null}

        {matches.length > 0 ? (
          <>
            <p className="font-display text-[15px] leading-[22px] text-faded">
              {matches.length === 1 ? "Is this you?" : "Which one is you?"}
            </p>
            <ul className="flex flex-col border-y border-[#E7D9C4] text-left">
              {matches.map((match) => (
                <li key={match.choice} className="border-b border-[#E7D9C4] last:border-b-0">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => found && void choose(found.search, match.choice)}
                    className="flex min-h-14 w-full items-center justify-between gap-3 px-1 py-3 text-left font-display text-[18px] text-bark transition-colors hover:text-ink focus-visible:text-ink focus-visible:outline-none disabled:opacity-60"
                  >
                    <span>{match.displayName}</span>
                    <span aria-hidden className="text-[20px] text-ink">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {searched ? (
          <p className="font-display text-[14px] leading-5 text-faded">
            Can't find your name? Send Laura or Lucien a message.
          </p>
        ) : null}
      </div>
    </>
  );
}

function GatePage() {
  const { passed } = Route.useLoaderData();

  return (
    <div className="lulo-paper relative flex min-h-svh w-full flex-col items-center justify-center overflow-hidden px-6 text-ink">
      <div
        aria-hidden
        className="lulo-sway pointer-events-none absolute -top-9 -left-12 w-[min(168px,20svh)] lg:-top-12 lg:-left-14 lg:w-[236px]"
        style={{ "--sway-duration": "13s" } as React.CSSProperties}
      >
        <img
          alt=""
          src="/art/olive-branch.webp"
          fetchPriority="high"
          srcSet="/art/olive-branch-320.webp 320w, /art/olive-branch.webp 435w"
          sizes="(min-width: 64rem) 236px, min(168px, 20svh)"
          className="lulo-grow block w-full"
        />
      </div>
      <div
        aria-hidden
        className="lulo-sway pointer-events-none absolute -right-12 -bottom-9 w-[min(168px,20svh)] lg:-right-14 lg:-bottom-12 lg:w-[236px]"
        style={
          {
            "--sway-duration": "16s",
            "--sway-delay": "-4s",
            "--sway-origin": "bottom right",
          } as React.CSSProperties
        }
      >
        {/* Mirrored asset, so it has to grow from the opposite corner. */}
        <img
          alt=""
          src="/art/olive-branch-flipped.webp"
          srcSet="/art/olive-branch-flipped-320.webp 320w, /art/olive-branch-flipped.webp 435w"
          sizes="(min-width: 64rem) 236px, min(168px, 20svh)"
          className="lulo-grow lulo-grow-rev block w-full"
          style={{ "--grow-delay": "260ms" } as React.CSSProperties}
        />
      </div>

      {/* Sits slightly above true centre — optically centred rather than
          mathematically, since the eye reads a form as bottom-heavy. */}
      <div className="relative z-10 mb-14 flex w-full max-w-[340px] flex-col items-center text-center short:mb-0">
        <Monogram className="w-[58px] lg:w-[78px] short:w-10" />

        <h1
          className="lulo-rise mt-5 font-title text-[length:min(50px,12vw)] leading-[1.15] tracking-[-0.045em] whitespace-nowrap lg:mt-6 lg:text-[60px] short:mt-2"
          style={{ "--rise-delay": "1500ms" } as React.CSSProperties}
        >
          {/* Spaces, not padding — padding renders the gap but leaves the
              accessible name and copied text as "LauraandLucien". One line,
              shrinking with the width on the narrowest phones. */}
          Laura <span className="font-script text-[0.48em] tracking-normal">and</span> Lucien
        </h1>

        <span
          className="lulo-rise mt-8 block h-px w-11 bg-amber short:mt-4"
          style={{ "--rise-delay": "1700ms" } as React.CSSProperties}
        />

        <GateForm letIn={passed} />
      </div>
    </div>
  );
}
