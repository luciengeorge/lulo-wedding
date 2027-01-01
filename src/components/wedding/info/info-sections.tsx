import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, type ReactNode, useEffect, useId, useRef, useState } from "react";

import type { ScheduleEvent, ShownFaq, ShownTravelNote } from "@/lib/functions/home-content";
import type { FaqBlock, Hotel } from "@/lib/wedding-info";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { HotelSketch } from "@/components/wedding/hotel-sketch";
import { SectionHeading, sectionWidth } from "@/components/wedding/section-heading";
import { getGiftAccount, getGiftLabels } from "@/lib/functions/gifts";
import { displayIban, displaySortCode } from "@/lib/schemas/gift-account";
import { cn } from "@/lib/utils";
import {
  AIRPORT_TAXI,
  BEIRUT_GUIDE,
  BEIRUT_HOTELS,
  NEARBY_HOTELS,
  PLACES,
  ROOM_BLOCK,
  TAXI,
  telHref,
  TOURS,
  WINERIES,
} from "@/lib/wedding-info";

/**
 * The home page below the hero: one section per thing a guest needs, each
 * reachable from the jump bar by its `#id`.
 *
 * Unconfirmed details are drawn as such ("To be confirmed", in the pending
 * colour), never invented. They come from src/lib/wedding-info.ts, and the parts
 * that depend on who is looking (events, FAQ, travel notes) from the loader.
 */

function InfoSection({
  id,
  eyebrow,
  title,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      // Focusable so the jump bar can move keyboard focus here.
      tabIndex={-1}
      // Clear of the sticky bar when jumped to.
      className="scroll-mt-(--jump-h) pt-14 pb-2 outline-none md:grid md:grid-cols-[31%_minmax(0,1fr)] md:gap-10 lg:grid-cols-[304px_1fr] lg:gap-24 lg:pt-24 short:pt-8"
    >
      <SectionHeading
        id={`${id}-title`}
        eyebrow={eyebrow}
        title={title}
        className="md:sticky md:top-[calc(var(--jump-h)+2rem)] md:self-start lg:top-28"
      />
      <div className="mt-6 md:mt-1 lg:mt-3">{children}</div>
    </section>
  );
}

function Pending({ children }: { children: ReactNode }) {
  return <span className="text-pending italic">{children}</span>;
}

/** Small caps heading inside a section: "SHUTTLES", "IN BEIRUT". */
function Subhead({ children }: { children: ReactNode }) {
  return (
    <h3 className="font-display text-xs leading-4 font-semibold tracking-[0.18em] text-ink uppercase">{children}</h3>
  );
}

const body = "font-display text-[17px] leading-[25px] text-bark";

type InfoSectionsProps = {
  showRegistry?: boolean;
  events: readonly ScheduleEvent[];
  faqs: readonly ShownFaq[];
  travelNotes: readonly ShownTravelNote[];
};

export function InfoSections({ events, faqs, travelNotes, showRegistry = true }: InfoSectionsProps) {
  return (
    <div className={sectionWidth}>
      <Schedule events={events} />
      <Travel events={events} notes={travelNotes} />
      <Stay />
      <Faq faqs={faqs} />
      <Discover />
      {showRegistry ? <Registry /> : null}
    </div>
  );
}

function Schedule({ events }: { events: readonly ScheduleEvent[] }) {
  return (
    <InfoSection id="schedule" eyebrow="Schedule · July 2027" title={events.length > 1 ? "The weekend" : "The day"}>
      <Accordion render={<ol />} multiple className="-mt-7">
        {events.map((event) => (
          <EventRow key={event.key} event={event} />
        ))}
      </Accordion>
    </InfoSection>
  );
}

/** Marks a detail that is only for some events, such as "Brunch". */
function OnlyFor({ label }: { label: string | null }) {
  if (!label) return null;
  return (
    <span className="font-display text-[11px] leading-4 font-semibold tracking-[0.18em] text-faded uppercase">
      {label}
    </span>
  );
}

const names = new Intl.ListFormat("en-GB", { type: "conjunction" });

/** Where each event sits around the wedding, which is how the planner wants guests to read the weekend. */
const DAY_LABEL: Record<ScheduleEvent["key"], string> = {
  preWedding: "Two days before",
  wedding: "The day",
  brunch: "The day after",
};

/**
 * One day on the timeline. The wedding is always open and set in red, so it reads
 * first even though the days stay in date order; the others fold to one line that
 * still says where and when, so nobody stops at the 17th thinking that is all.
 */
function EventRow({ event }: { event: ScheduleEvent }) {
  const main = event.key === "wedding";

  const date = (
    <span aria-hidden className="flex w-14 shrink-0 flex-col items-center pt-0.5">
      <span
        className={cn(
          "font-display leading-none font-semibold",
          main ? "text-[40px] text-ink" : "text-[30px] text-bark",
        )}
      >
        {event.day}
      </span>
      <span
        className={cn(
          "pt-1.5 font-display text-[11px] leading-[14px] font-semibold tracking-[0.18em] uppercase",
          main ? "text-ink" : "text-faded",
        )}
      >
        {event.weekday.slice(0, 3)}
      </span>
    </span>
  );

  const Heading = main ? "div" : "span";
  const Title = main ? "h3" : "span";
  const heading = (
    <Heading className="flex flex-col gap-0.5">
      <span className="font-display text-[11px] leading-4 font-semibold tracking-[0.18em] text-faded uppercase">
        {DAY_LABEL[event.key]}
      </span>
      <Title
        className={cn("font-display font-medium text-bark", main ? "text-[24px] leading-8" : "text-[20px] leading-7")}
      >
        <span className="sr-only">
          {event.weekday} {event.day} July:{" "}
        </span>
        {event.name}
      </Title>
      {event.for.length > 0 ? (
        <span className="font-display text-base leading-[22px] text-faded italic">For {names.format(event.for)}</span>
      ) : null}
    </Heading>
  );

  if (main) {
    return (
      <li className="flex gap-[18px] border-b border-rule py-7">
        {date}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {heading}
          <EventDetails event={event} />
        </div>
      </li>
    );
  }

  return (
    <AccordionItem render={<li />} value={event.key} className="border-b border-rule">
      <AccordionTrigger className="gap-[18px] pt-6 pb-3">
        <span className="flex flex-1 items-start gap-[18px]">
          {date}
          <span className="flex min-w-0 flex-col">
            {heading}
            <span className="grid grid-rows-[1fr] group-aria-expanded/trigger:invisible group-aria-expanded/trigger:grid-rows-[0fr] motion-safe:transition-[grid-template-rows] motion-safe:duration-200 motion-safe:ease-out">
              <span className="overflow-hidden text-base leading-[22px] text-faded">
                <span className="block pt-1 pb-3">{oneLine(event)}</span>
              </span>
            </span>
          </span>
        </span>
      </AccordionTrigger>
      <AccordionContent className="flex flex-col gap-3 pb-7 pl-[74px]">
        <EventDetails event={event} />
      </AccordionContent>
    </AccordionItem>
  );
}

/** The folded line: what is known, or that nothing is yet. */
function oneLine(event: ScheduleEvent): string {
  const known = [event.venue ?? event.area, event.time, event.dress].filter(Boolean);
  return known.length > 0 ? known.join(" · ") : "Place, time and dress code to come";
}

function EventDetails({ event }: { event: ScheduleEvent }) {
  const nothingYet = !event.area && !event.venue && !event.time && !event.dress && !event.shuttle;

  return (
    <>
      {nothingYet ? (
        <p className="font-display text-base leading-[22px]">
          <Pending>Place, time and dress code to come.</Pending>
        </p>
      ) : (
        <dl className="grid grid-cols-[60px_1fr] gap-x-2.5 gap-y-2 font-display text-base leading-[22px] text-bark">
          <Fact label="Where">
            {event.venue ? (
              [event.venue, event.area].filter(Boolean).join(", ")
            ) : event.area ? (
              <>
                {event.area}, <Pending>venue to be confirmed</Pending>
              </>
            ) : (
              <Pending>To be confirmed</Pending>
            )}
          </Fact>
          <Fact label="Time">{event.time ?? <Pending>To be confirmed</Pending>}</Fact>
          <Fact label="Dress">{event.dress ?? <Pending>To be confirmed</Pending>}</Fact>
          {event.shuttle ? (
            <Fact label="Travel">
              Shuttle from {event.shuttle.from}
              {event.shuttle.time ? (
                ` at ${event.shuttle.time}`
              ) : (
                <>
                  , <Pending>time to be confirmed</Pending>
                </>
              )}
            </Fact>
          ) : null}
        </dl>
      )}

      {event.goodToKnow ? (
        <div className="flex flex-col gap-1 rounded-[3px] bg-paper-deep px-4 py-3.5">
          <p className="font-display text-[11px] leading-4 font-semibold tracking-[0.18em] text-ink uppercase">
            Good to know
          </p>
          <p className="font-display text-base leading-[22px] text-bark">{event.goodToKnow}</p>
        </div>
      ) : null}

      {event.calendar ? (
        <a
          href="/api/calendar/wedding"
          className="mt-1 flex items-center gap-2 self-start font-display text-xs leading-4 font-semibold tracking-[0.16em] text-ink"
        >
          <svg aria-hidden width="14" height="14" viewBox="0 0 14 14" fill="none" className="shrink-0">
            <rect x="1.5" y="2.5" width="11" height="10" rx="1" stroke="currentColor" />
            <path d="M1.5 5.5h11M4.5 1v3M9.5 1v3" stroke="currentColor" />
          </svg>
          <span className="border-b border-amber pb-0.5">ADD TO CALENDAR</span>
        </a>
      ) : null}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-[11px] leading-5 font-semibold tracking-[0.16em] text-faded uppercase">{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

/** A labelled block in a list of them, ruled off from the next. */
function Item({
  title,
  onlyFor = null,
  children,
  className,
}: {
  title: string;
  onlyFor?: string | null;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5 border-t border-rule py-[18px]", className)}>
      <OnlyFor label={onlyFor} />
      <Subhead>{title}</Subhead>
      {children}
    </div>
  );
}

function TaxiContact() {
  return (
    <p className={body}>
      Alternatively, if you prefer to book a taxi, you can contact{" "}
      <strong className="font-semibold">{TAXI.name}</strong> at{" "}
      {TAXI.numbers.map((number, index) => (
        <Fragment key={number}>
          {index > 0 ? " / " : null}
          <a
            href={telHref(number)}
            className="whitespace-nowrap text-ink underline decoration-amber underline-offset-4"
          >
            {number}
          </a>
        </Fragment>
      ))}
      .
    </p>
  );
}

function Travel({ events, notes }: { events: readonly ScheduleEvent[]; notes: readonly ShownTravelNote[] }) {
  const withShuttle = events.filter((event) => event.shuttle);
  const onlyWedding = withShuttle.length === 1 && withShuttle[0]?.key === "wedding";

  return (
    <InfoSection id="travel" eyebrow="Travel" title="Getting there">
      <p className="font-display text-lg leading-[27px] text-bark">
        Faraya is approximately a 1 to 1.5-hour drive from Beirut, depending on traffic. During summer weekends, the
        roads can get busy, so we recommend allowing a little extra travel time, especially on the wedding day.
      </p>

      <div className="mt-[26px] flex flex-col border-b border-rule">
        {withShuttle.length > 0 ? (
          <Item title="Shuttles">
            {onlyWedding && withShuttle[0]?.shuttle ? (
              <p className={body}>
                For your convenience, we have arranged shuttle services between {withShuttle[0].shuttle.from} and the
                wedding venue.{" "}
                {withShuttle[0].shuttle.time ? (
                  `Shuttles will be heading to the ceremony location at ${withShuttle[0].shuttle.time}.`
                ) : (
                  <Pending>Times to be confirmed.</Pending>
                )}
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {withShuttle.map((event) =>
                  event.shuttle ? (
                    <li key={event.key} className={body}>
                      {event.name}: from {event.shuttle.from}
                      {event.shuttle.time ? (
                        ` at ${event.shuttle.time}`
                      ) : (
                        <>
                          , <Pending>time to be confirmed</Pending>
                        </>
                      )}
                    </li>
                  ) : null,
                )}
              </ul>
            )}
          </Item>
        ) : null}
        <Item title="From the airport">
          <p className={body}>
            Book your ride from Beirut airport on the {AIRPORT_TAXI.name} app. It is safe, and they know we have guests
            arriving.{" "}
            {AIRPORT_TAXI.code ? (
              <>
                Use the code <span className="font-semibold">{AIRPORT_TAXI.code}</span> for a discount.
              </>
            ) : (
              <Pending>Discount code to come.</Pending>
            )}
          </p>
        </Item>
        <Item title="Taxi">
          <TaxiContact />
        </Item>
        {notes.map((note) => (
          <Item key={note.title} title={note.title} onlyFor={note.onlyFor}>
            <p className={body}>{note.pending ? <Pending>{note.text}</Pending> : note.text}</p>
          </Item>
        ))}
      </div>
    </InfoSection>
  );
}

function Stay() {
  return (
    <InfoSection id="stay" eyebrow="Stay" title="Where to stay">
      <div className="flex flex-col gap-2.5">
        <h3 className="font-display text-[26px] leading-8 font-medium text-bark">{ROOM_BLOCK.hotel}</h3>
        <p className={body}>
          To make your stay as comfortable and enjoyable as possible, we’ve arranged special room rates at the{" "}
          {ROOM_BLOCK.hotel}, with the available room categories and rates listed below.
        </p>
      </div>
      <HotelSketch />

      <table className="mt-4 w-full border-b border-rule">
        <thead>
          <tr className="font-display text-xs leading-4 font-semibold tracking-[0.18em] text-faded uppercase">
            <th scope="col" className="pb-2 text-left font-semibold">
              Room
            </th>
            <th scope="col" className="pb-2 pl-3 text-right font-semibold">
              17 July
            </th>
            <th scope="col" className="pb-2 pl-3 text-right font-semibold">
              Other nights
            </th>
          </tr>
        </thead>
        <tbody>
          {ROOM_BLOCK.rooms.map((room) => (
            <tr key={room.name} className="border-t border-rule align-baseline">
              <th scope="row" className="py-3 text-left font-normal">
                <span className="block font-display text-[17px] leading-6 text-bark">{room.name}</span>
                <span className="block font-display text-[14px] leading-5 text-faded">{room.detail}</span>
              </th>
              <td className="py-3 pl-3 text-right font-display text-[17px] leading-6 text-bark tabular-nums">
                ${room.weddingNight}
              </td>
              <td className="py-3 pl-3 text-right font-display text-[17px] leading-6 text-bark tabular-nums">
                ${room.otherNights}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 font-display text-[14px] leading-5 text-faded">{ROOM_BLOCK.terms}</p>

      {ROOM_BLOCK.booking ? (
        <a
          href={ROOM_BLOCK.booking.href}
          className="mt-4 flex h-[52px] items-center justify-center rounded-[3px] bg-ink font-display text-[15px] font-semibold tracking-[0.16em] text-paper uppercase"
        >
          {ROOM_BLOCK.booking.label}
        </a>
      ) : (
        <p className="mt-4 flex h-[50px] items-center justify-center rounded-[3px] border border-dashed border-pending/40 font-display text-[13px] font-semibold tracking-[0.16em] text-pending">
          BOOKING DETAILS TO COME
        </p>
      )}

      <Accordion>
        <HotelList title="Near the venue" hotels={NEARBY_HOTELS} />
        <HotelList title="In Beirut" hotels={BEIRUT_HOTELS} />
      </Accordion>
    </InfoSection>
  );
}

function RowSummary({ title, detail, heading = "h4" }: { title: string; detail: string; heading?: "h3" | "h4" }) {
  return (
    <AccordionTrigger
      heading={heading}
      className="py-2.5 text-[17px] leading-6 max-[410px]:gap-2 max-[410px]:text-base"
    >
      <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
      <span className="text-[14px] leading-5 text-faded max-[410px]:text-[13px]">{detail}</span>
    </AccordionTrigger>
  );
}

function HotelList({ title, hotels }: { title: string; hotels: readonly Hotel[] }) {
  const link = "text-ink underline decoration-amber underline-offset-4";

  return (
    <div className="mt-7 flex flex-col gap-3">
      <Subhead>{title}</Subhead>
      <ul aria-label={title} className="border-b border-rule">
        {hotels.map((hotel) => (
          <AccordionItem render={<li />} key={hotel.name} value={hotel.name} className="border-t border-rule">
            <RowSummary title={hotel.name} detail={hotel.location} />
            <AccordionContent className="flex flex-col gap-2 pb-3.5 font-display text-base leading-[22px] text-bark">
              <p>{hotel.text}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2 leading-6">
                <a
                  className={link}
                  href={hotel.href}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={`Hotel website for ${hotel.name}`}
                >
                  Hotel website
                </a>
                {hotel.phone ? (
                  <a className={link} href={telHref(hotel.phone)} aria-label={`Call ${hotel.name}`}>
                    Call
                  </a>
                ) : null}
                {hotel.email ? (
                  <a className={link} href={`mailto:${hotel.email}`} aria-label={`Email ${hotel.name}`}>
                    Email
                  </a>
                ) : null}
              </div>
            </AccordionContent>
          </AccordionItem>
        ))}
      </ul>
    </div>
  );
}

function FaqAnswerBlock({ block }: { block: FaqBlock }) {
  switch (block.type) {
    case "taxi":
      return <TaxiContact />;
    case "paragraph":
      return <p className={body}>{block.text}</p>;
    case "list":
      return (
        <ul className="flex list-disc flex-col gap-1 pl-5">
          {block.items.map((item) => (
            <li key={item} className={body}>
              {item}
            </li>
          ))}
        </ul>
      );
    default: {
      const exhaustive: never = block;
      return exhaustive;
    }
  }
}

function Faq({ faqs }: { faqs: readonly ShownFaq[] }) {
  return (
    <InfoSection id="faq" eyebrow="FAQ" title="Good to know">
      <Accordion multiple hiddenUntilFound className="border-b border-rule">
        {faqs.map((faq) => (
          <AccordionItem key={faq.question} value={faq.question} className="border-t border-rule">
            <AccordionTrigger className="gap-5 py-4 text-[19px] leading-[26px] font-semibold">
              <span className="flex flex-col gap-1">
                <OnlyFor label={faq.onlyFor} />
                {faq.question}
              </span>
            </AccordionTrigger>
            <AccordionContent className="flex flex-col gap-2 pb-5 sm:pr-9">
              {faq.answer.map((block, index) => (
                <FaqAnswerBlock key={`${faq.question}-${index}`} block={block} />
              ))}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </InfoSection>
  );
}

function MapLink({ name, query }: { name: string; query: string }) {
  return (
    <a
      href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${query}, Lebanon`)}`}
      target="_blank"
      rel="noreferrer"
      aria-label={`${name} on Google Maps`}
      className="inline-flex min-h-11 items-center font-display text-[17px] leading-5 text-ink underline decoration-amber underline-offset-4"
    >
      {name}
    </a>
  );
}

function GuideGroup({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <AccordionItem value={title} className="scroll-mt-(--jump-h) border-t border-rule">
      <RowSummary title={title} detail={`${count} places`} />
      <AccordionContent className="pb-3">{children}</AccordionContent>
    </AccordionItem>
  );
}

function Discover() {
  const guide = useRef<HTMLDivElement>(null);

  function revealGroup() {
    const row = guide.current?.querySelector<HTMLElement>('[data-slot="accordion-item"][data-open]');
    if (!row) return;
    // "nearest" won't scroll a list that extends past both edges of the screen.
    const barHeight = Number.parseFloat(getComputedStyle(row).scrollMarginTop);
    const fits = row.offsetHeight <= window.innerHeight - barHeight;
    row.scrollIntoView({ block: fits ? "nearest" : "start" });
  }

  return (
    <InfoSection id="discover" eyebrow="Discover" title="Lebanon">
      <p className="font-display text-lg leading-[27px] text-faded italic">
        If you’re staying a little longer, here’s where we’d take you.
      </p>
      <Accordion
        ref={guide}
        onValueChange={() => {
          if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(revealGroup);
        }}
        onTransitionEnd={(event) => {
          // The previous row may finish collapsing after the new row opens.
          if (event.propertyName === "height") requestAnimationFrame(revealGroup);
        }}
      >
        <div className="mt-7 flex flex-col gap-3">
          <Subhead>Eat &amp; drink in Beirut</Subhead>
          <div className="border-b border-rule">
            {BEIRUT_GUIDE.map(({ title, category, venues }) => (
              <GuideGroup key={title} title={title} count={venues.length}>
                <ul className="grid grid-cols-2 gap-x-4">
                  {venues.map((name) => (
                    <li key={name}>
                      <MapLink name={name} query={`${name} ${category}, Beirut`} />
                    </li>
                  ))}
                </ul>
              </GuideGroup>
            ))}
          </div>
        </div>
        <div className="mt-7 flex flex-col gap-3">
          <Subhead>Days out</Subhead>
          <div className="border-b border-rule">
            <GuideGroup title="Sightseeing" count={PLACES.length}>
              <ul className="flex flex-col gap-3">
                {PLACES.map((place) => (
                  <li key={place.name}>
                    <div className="flex items-center justify-between gap-3">
                      <MapLink name={place.name} query={place.name} />
                      <span className="font-display text-[15px] text-faded italic">{place.kind}</span>
                    </div>
                    <p className={body}>{place.text}</p>
                  </li>
                ))}
              </ul>
              <p className={cn(body, "mt-4")}>
                {TOURS.contact ? (
                  `For a guided day trip, contact ${TOURS.contact}.`
                ) : (
                  <Pending>Contact details for guided day trips to come.</Pending>
                )}
              </p>
            </GuideGroup>
            <GuideGroup title="Wine tours" count={WINERIES.length}>
              <ul>
                {WINERIES.map(({ name, town }) => (
                  <li key={name} className="flex items-center justify-between gap-3">
                    <MapLink name={name} query={`${name}, ${town}`} />
                    <span className="font-display text-[15px] text-faded italic">{town}</span>
                  </li>
                ))}
              </ul>
            </GuideGroup>
          </div>
        </div>
      </Accordion>
    </InfoSection>
  );
}

function useGiftClipboard() {
  const latestCopy = useRef(0);
  const [feedback, setFeedback] = useState<{ field: string; status: "copying" | "copied" | "failed" } | null>(null);
  useEffect(() => {
    if (!feedback || feedback.status === "copying") return;
    const timeout = window.setTimeout(() => setFeedback(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [feedback]);

  async function copy(button: HTMLButtonElement, value: string, verify: () => Promise<void>) {
    setFeedback({ field: button.id, status: "copying" });
    const request = ++latestCopy.current;
    const current = () => latestCopy.current === request && button.isConnected;
    const text = verify().then(() => {
      if (!current()) throw new Error("Copy cancelled");
      return new Blob([value], { type: "text/plain" });
    });

    async function write() {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        // Safari needs the write to start during the tap. Defer the data until the check succeeds.
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": text })]);
      } else {
        await text;
        if (current()) await navigator.clipboard.writeText(value);
      }
    }

    // Clipboard permission can fail first. Only offer manual copy for a verified account.
    const [check, result] = await Promise.allSettled([text, write()]);
    if (latestCopy.current !== request) return;
    if (check.status !== "fulfilled" || !current()) {
      setFeedback(null);
      return;
    }
    setFeedback({ field: button.id, status: result.status === "fulfilled" ? "copied" : "failed" });
  }

  function cancel() {
    latestCopy.current++;
    setFeedback(null);
  }

  return { copy, feedback, cancel };
}

type GiftClipboard = ReturnType<typeof useGiftClipboard>;

export function Registry() {
  const clipboard = useGiftClipboard();
  const section = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const node = section.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)?.isIntersecting ?? false), {
      rootMargin: "400px",
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const labels = useQuery({
    queryKey: ["gift-labels"],
    queryFn: () => getGiftLabels(),
    enabled: near,
    refetchInterval: 30_000,
    gcTime: 0,
    retry: false,
  });

  const banks = labels.isError || labels.isPaused ? undefined : labels.data;

  return (
    <InfoSection id="registry" eyebrow="Registry" title="Gifts">
      <div ref={section} className="ph-no-capture sentry-block">
        <p className="font-display text-lg leading-[27px] text-faded italic">
          We can’t wait to have you with us in July.{" "}
          {banks?.length
            ? "If you’d like to give us a gift, you can use " +
              (banks.length === 1 ? "the account below." : "one of the accounts below.")
            : null}
        </p>
        {near && (labels.isPending || labels.isPaused) ? (
          <p className={body} role="status">
            {labels.isPaused ? "You’re offline. The registry will load when you reconnect." : "Loading the registry…"}
          </p>
        ) : labels.isError ? (
          <button
            type="button"
            className="min-h-11 font-display text-ink underline"
            onClick={() => void labels.refetch()}
          >
            Couldn’t load the registry. Try again
          </button>
        ) : banks?.length ? (
          <Accordion className="mt-6 border-b border-rule" onValueChange={clipboard.cancel}>
            {banks.map(({ id, bank, currency }) => (
              <AccordionItem key={id} value={id} className="border-t border-rule">
                <RowSummary heading="h3" title={bank} detail={currency} />
                <AccordionContent>{near ? <GiftDetails id={id} clipboard={clipboard} /> : null}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        ) : null}
      </div>
    </InfoSection>
  );
}

function GiftDetails({ id, clipboard }: { id: string; clipboard: GiftClipboard }) {
  const client = useQueryClient();
  const account = useQuery({
    queryKey: ["gift-account", id],
    queryFn: () => getGiftAccount({ data: { id } }),
    refetchInterval: 30_000,
    networkMode: "always",
    gcTime: 0,
    retry: false,
  });

  useEffect(() => {
    if (account.data === null) void client.invalidateQueries({ queryKey: ["gift-labels"] });
  }, [account.data, client]);

  // A replacement always has a new ID. Only a fresh read of this ID authorises a copy.
  async function verify() {
    const fresh = await account.refetch({ throwOnError: true });
    if (!fresh.data) throw new Error("Account withdrawn");
  }

  if (account.isPending)
    return (
      <p className={body} role="status">
        Loading details…
      </p>
    );
  if (account.isError || !account.data)
    return (
      <p className={body} role="alert">
        Details unavailable. Please refresh the page.
      </p>
    );

  const { holder, iban, bic, sortCode, accountNumber } = account.data;
  const local = sortCode && accountNumber;
  const heading = "border-t border-rule pt-4 font-display text-lg text-ink";
  return (
    <div className="flex flex-col gap-4 pb-5">
      <dl>
        <GiftField label="Account holder" value={holder} verify={verify} clipboard={clipboard} />
      </dl>
      {local ? (
        <>
          <h4 className={heading}>UK transfers</h4>
          <dl className="flex flex-col gap-3">
            <GiftField
              label="Sort code"
              value={sortCode}
              display={displaySortCode(sortCode)}
              verify={verify}
              clipboard={clipboard}
            />
            <GiftField label="Account number" value={accountNumber} verify={verify} clipboard={clipboard} />
          </dl>
          <h4 className={heading}>International transfers</h4>
        </>
      ) : null}
      <dl className="flex flex-col gap-3">
        <GiftField label="IBAN" value={iban} display={displayIban(iban)} verify={verify} clipboard={clipboard} />
        <GiftField label="BIC / SWIFT" value={bic} verify={verify} clipboard={clipboard} />
      </dl>
    </div>
  );
}

function GiftField({
  label,
  value,
  display = value,
  verify,
  clipboard,
}: {
  label: string;
  value: string;
  display?: string;
  verify: () => Promise<void>;
  clipboard: GiftClipboard;
}) {
  const field = useId();
  const status = clipboard.feedback?.field === field ? clipboard.feedback.status : null;

  return (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-3">
      <dt className="font-display text-[11px] font-semibold tracking-[0.16em] text-faded uppercase">{label}</dt>
      <dd className="col-start-1 font-display text-base wrap-anywhere text-bark tabular-nums select-all">
        <span className={cn("rounded-sm", (status === "copying" || status === "copied") && "bg-amber/20")}>
          {display}
        </span>
      </dd>
      <dd className="col-start-2 row-span-2 row-start-1">
        <button
          type="button"
          className="min-h-11 min-w-16 text-right font-display text-base text-ink underline decoration-amber underline-offset-4"
          id={field}
          aria-disabled={status === "copying"}
          aria-label={`Copy ${label}`}
          onClick={(event) => {
            if (status !== "copying") void clipboard.copy(event.currentTarget, value, verify);
          }}
        >
          <span aria-live="polite">{status === "copying" ? "Copying…" : status === "copied" ? "Copied" : "Copy"}</span>
        </button>
      </dd>
      {status === "failed" ? (
        <dd className="col-span-2 font-display text-faded" role="status">
          Select the text to copy it manually.
        </dd>
      ) : null}
    </div>
  );
}
