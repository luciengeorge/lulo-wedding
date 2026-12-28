import type {
  ColumnFiltersState,
  FilterFn,
  RowSelectionState,
  SortFn,
  SortingState,
  Updater,
} from "@tanstack/react-table";

import { MoreHorizontalIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  columnFacetingFeature,
  columnFilteringFeature,
  columnVisibilityFeature,
  createColumnHelper,
  createFacetedRowModel,
  createFacetedUniqueValues,
  createFilteredRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
} from "@tanstack/react-table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import type { InvitedToFilter, InvitedViaFilter, NextStep, RsvpState } from "@/lib/party-filters";
import type { AdminTab } from "@/lib/schemas/admin-search";

import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  foldForSearch,
  matchesAny,
  matchesInvitedTo,
  matchesInvitedVia,
  partySearchText,
  statusOf,
  tabOf,
} from "@/lib/party-filters";
import { INVITE_EVENTS, LINK_LABEL, WAVE_LABEL, WHO_LABEL } from "@/lib/party-labels";
import { cn } from "@/lib/utils";

import type { PartyRow } from "./party-row";

import {
  LabelledDots,
  NextStepButton,
  rsvpText,
  StatusDots,
  StatusDotsHeader,
  StatusLine,
  StatusPill,
} from "./party-status";
import { RelativeTime, useNow } from "./relative-time";

/**
 * The guest list itself, on TanStack Table.
 *
 * Every row is loaded once (see `admin.listParties`) and TanStack owns search,
 * filtering and sorting from there, so the couple get instant results with no
 * round trip. The table state lives inside the table — the toolbar reads and
 * writes it through `table.state` and the column APIs rather than keeping a
 * second copy alongside.
 *
 * Rendering is windowed rather than paginated: all the rows are already here, so
 * `useRowWindow` just grows how many of them reach the DOM as you scroll.
 *
 * Colours are written as literals rather than the app's semantic tokens on
 * purpose: this table is a deliberate departure from the wedding's cream-and-red
 * system (see the note in src/routes/admin.tsx), and the spec fixes each value.
 * Widths are fixed too, so the lanes hold across 400 rows — a table that
 * re-measures per page makes scanning one column impossible.
 */

export type GuestListTableMeta = {
  siteUrl: string;
  onEdit: (party: PartyRow) => void;
  /** The row's next-step button was pressed. */
  onStep?: (party: PartyRow, step: NextStep) => void;
  selectionDisabled?: boolean;
};

type GuestListColumnMeta = {
  width?: number;
  align?: "right";
  /** Lets the cell wrap instead of cutting its text short. */
  wrap?: boolean;
};

/** Attending first, then who still might come, then the settled negatives. */
const RSVP_RANK: Record<RsvpState, number> = { attending: 0, awaiting: 1, declined: 2, notInvited: 3 };

const sortByRsvpState: SortFn<GuestListFeatures, PartyRow> = (rowA, rowB) =>
  RSVP_RANK[rowA.original.rsvp.state] - RSVP_RANK[rowB.original.rsvp.state];

/**
 * Column filter values are sets of strings — OR within the dropdown. The toolbar
 * clears a filter with `undefined` rather than `[]`, but the guard is kept here
 * too: an empty set that reached these would match nothing and blank the table.
 */
function selectedValues(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

const filterByLink: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  matchesAny<string>(row.original.link, selectedValues(value));

const filterByWho: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  matchesAny<string>(row.original.who, selectedValues(value));

const filterByWave: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  matchesAny<string>(row.original.wave, selectedValues(value));

const filterByInvitedTo: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  matchesInvitedTo(row.original, selectedValues(value) as InvitedToFilter[]);

const filterByInvitedVia: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  matchesInvitedVia(row.original, selectedValues(value) as InvitedViaFilter[]);

/** The tab, held as this lane's filter because this lane is what the tabs sort by. */
const filterByTab: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) =>
  value === undefined || tabOf(row.original) === value;

/** One string per row, matched as a substring. Accents are folded on both sides. */
const filterBySearch: FilterFn<GuestListFeatures, PartyRow> = (row, _columnId, value) => {
  const needle = foldForSearch(String(value ?? ""));
  return needle === "" || partySearchText(row.original).includes(needle);
};

const features = tableFeatures({
  rowSelectionFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  globalFilteringFeature,
  // The tab counts: rows per tab under every other filter but the tab's own.
  columnFacetingFeature,
  facetedRowModel: createFacetedRowModel(),
  facetedUniqueValues: createFacetedUniqueValues(),
  columnVisibilityFeature,
  columnMeta: {} as GuestListColumnMeta,
  tableMeta: {} as GuestListTableMeta,
});

type GuestListFeatures = typeof features;

const helper = createColumnHelper<GuestListFeatures, PartyRow>();

const SELECTION_CHECKBOX_CLASS =
  "border-[#A1A1AA] bg-[#FFFFFF] focus-visible:border-[#A1A1AA] focus-visible:ring-[#A1A1AA]/50 data-checked:border-[#18181B] data-checked:bg-[#18181B] data-checked:text-[#FFFFFF] data-indeterminate:border-[#18181B] data-indeterminate:bg-[#18181B] data-indeterminate:text-[#FFFFFF]";

const columns = helper.columns([
  helper.display({
    id: "select",
    meta: { width: 44 },
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    header: ({ table }) => {
      const matching = table.getFilteredRowModel().rows.length;
      const selected = table.getFilteredSelectedRowModel().rows.length;
      return (
        <Checkbox
          aria-label={`Select all ${matching} matching parties`}
          checked={matching > 0 && selected === matching}
          indeterminate={selected > 0 && selected < matching}
          disabled={matching === 0 || table.options.meta?.selectionDisabled}
          onCheckedChange={(checked) => table.toggleAllRowsSelected(checked)}
          className={SELECTION_CHECKBOX_CLASS}
        />
      );
    },
    cell: ({ row, table }) => (
      <Checkbox
        data-tour="select"
        aria-label={`Select ${`${row.original.displayName} ${row.original.surname}`.trim()}`}
        checked={row.getIsSelected()}
        disabled={table.options.meta?.selectionDisabled}
        onCheckedChange={(checked) => row.toggleSelected(checked)}
        className={SELECTION_CHECKBOX_CLASS}
      />
    ),
  }),
  // Sorted on surname first: the sheet is a family list, and the couple look for
  // families by surname even though the name is the line they read.
  helper.accessor((party) => foldForSearch(`${party.surname} ${party.displayName}`), {
    id: "party",
    header: "Guest",
    meta: { width: 210 },
    sortDescFirst: false,
    enableColumnFilter: false,
    enableGlobalFilter: true,
    cell: ({ row }) => (
      <div className="flex flex-col gap-px">
        <span className="truncate text-[13.5px] font-medium">{row.original.displayName}</span>
        {row.original.surname === "" ? null : (
          <span className="truncate text-[12px] text-[#A1A1AA]">{row.original.surname}</span>
        )}
      </div>
    ),
  }),

  // The effective invite, so a party where the couple asked two of five to the
  // brunch shows the brunch chip even though the party's own flag is off.
  helper.accessor((party) => INVITE_EVENTS.filter((event) => party.invitedTo[event.key]).length, {
    id: "invitedTo",
    header: "Invited to",
    meta: { width: 170 },
    enableSorting: false,
    filterFn: filterByInvitedTo,
    enableGlobalFilter: false,
    // A party invited to nothing gets a holding page instead of the RSVP, so it
    // is flagged here for the couple to catch before the link goes out.
    cell: ({ row }) => {
      const events = INVITE_EVENTS.filter((event) => row.original.invitedTo[event.key]);
      return (
        <div className="flex items-center gap-1">
          {events.map((event) => (
            <span
              key={event.flag}
              title={event.label}
              className="flex h-[21px] items-center rounded-[5px] bg-[#F4F4F5] px-1.5 text-[10.5px] font-medium text-[#52525B]"
            >
              {event.chip}
            </span>
          ))}
          {events.length === 0 ? (
            <span
              title="Invited to no events yet. Their link shows a holding page, not the RSVP."
              className="flex h-[21px] items-center rounded-[5px] bg-[#FEF3C7] px-1.5 text-[10.5px] font-medium text-[#92400E]"
            >
              No events
            </span>
          ) : null}
        </div>
      );
    },
  }),

  helper.accessor((party) => tabOf(party), {
    id: "status",
    header: "Where it's at",
    meta: { width: 280 },
    enableSorting: false,
    filterFn: filterByTab,
    enableGlobalFilter: false,
    cell: ({ row }) => <StatusCell party={row.original} />,
  }),

  helper.display({
    id: "dots",
    header: () => <StatusDotsHeader />,
    meta: { width: 252 },
    cell: ({ row }) => <DotsCell party={row.original} />,
  }),

  helper.display({
    id: "next",
    header: "What to do",
    meta: { width: 190, wrap: true },
    cell: ({ row, table }) => <NextStepCell party={row.original} meta={table.options.meta} />,
  }),

  // Beside the row's button rather than at the far end, so it is in reach
  // without scrolling past the details lanes that follow.
  helper.display({
    id: "actions",
    header: () => <span className="sr-only">More</span>,
    meta: { width: 56, align: "right" },
    cell: ({ row, table }) => <RowActions party={row.original} meta={table.options.meta} />,
  }),

  helper.accessor("headCount", {
    id: "seats",
    header: "Seats",
    meta: { width: 70 },
    sortDescFirst: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: ({ row }) => (
      <>
        <span className="text-[13px]" style={{ fontVariantNumeric: "tabular-nums" }}>
          {row.original.headCount}
        </span>
        {row.original.plusOneAllowed ? <span className="ml-1 text-[11.5px] text-[#71717A]">+1</span> : null}
      </>
    ),
  }),

  helper.accessor((party) => WHO_LABEL[party.who], {
    id: "whose",
    header: "Whose",
    meta: { width: 90 },
    sortDescFirst: false,
    // Filtered on the stored code, not the label, so the dropdown stays honest
    // if a label is ever reworded.
    filterFn: filterByWho,
    enableGlobalFilter: false,
    cell: (info) => info.getValue(),
  }),

  helper.accessor((party) => WAVE_LABEL[party.wave], {
    id: "wave",
    header: "Wave",
    meta: { width: 80 },
    sortDescFirst: false,
    filterFn: filterByWave,
    enableGlobalFilter: false,
    cell: (info) => info.getValue(),
  }),

  // The Link dropdown filters this lane because this is where the link is shown.
  helper.accessor(
    (party) => (party.whereFrom ? `${party.whereFrom} · ${LINK_LABEL[party.link]}` : LINK_LABEL[party.link]),
    {
      id: "whereFrom",
      header: "Where from",
      meta: { width: 140 },
      enableSorting: false,
      filterFn: filterByLink,
      enableGlobalFilter: false,
      cell: (info) => <span className="text-[#52525B]">{info.getValue()}</span>,
    },
  ),

  helper.accessor((party) => party.rsvp.state, {
    id: "rsvp",
    header: "RSVP",
    meta: { width: 170 },
    sortDescFirst: false,
    sortFn: sortByRsvpState,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: ({ row }) => <span className={RSVP_CLASS[row.original.rsvp.state]}>{rsvpText(row.original)}</span>,
  }),

  // Never-seen sorts as the oldest possible visit, so "most recent first" puts
  // the people who have looked at the top and the silent ones at the bottom.
  helper.accessor((party) => party.lastVisitAt ?? 0, {
    id: "lastSeen",
    header: "Last seen",
    meta: { width: 120 },
    sortDescFirst: true,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: ({ row }) =>
      row.original.lastVisitAt === undefined ? (
        <span className="text-[#C4C4C8]">Never</span>
      ) : (
        <RelativeTime at={row.original.lastVisitAt} className="text-[#52525B]" />
      ),
  }),

  helper.accessor((party) => party.contactPhone ?? "", {
    id: "phone",
    header: "Phone",
    meta: { width: 150 },
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: (info) => <span className="text-[#52525B]">{info.getValue()}</span>,
  }),

  // Never shown: the lane the Filters popover's "Invited via" filters on.
  helper.accessor((party) => party.invitedVia ?? "", {
    id: "invitedVia",
    enableSorting: false,
    filterFn: filterByInvitedVia,
    enableGlobalFilter: false,
  }),
]);

const HIDDEN = { invitedVia: false };
const shownColumns = columns.filter((column) => !(column.id && column.id in HIDDEN));

/** The lanes only hold if the table is at least as wide as their sum. */
const TABLE_WIDTH = shownColumns.reduce((sum, column) => sum + (column.meta?.width ?? 0), 0);

/** Convex hands back `undefined` until the query resolves; a fresh `[]` each render
 *  would invalidate every data-dependent row model. */
const NO_ROWS: PartyRow[] = [];

const RSVP_CLASS: Record<RsvpState, string> = {
  attending: "text-[#166534] font-medium",
  declined: "text-[#9F1239]",
  awaiting: "text-[#A1A1AA]",
  notInvited: "text-[#C4C4C8]",
};

export type GuestListSnapshot = {
  tab: AdminTab;
  filters: ColumnFiltersState;
  search: string | undefined;
  sorting: SortingState;
  selection: RowSelectionState;
};

/**
 * Builds the table. Called by the page rather than by `GuestListTable` so the
 * toolbar and the footer, which live up there, re-render on table state changes
 * and can read `table.state` directly.
 */
export function useGuestListTable(
  rows: PartyRow[] | undefined,
  meta: GuestListTableMeta,
  tab: AdminTab = "all",
  tour?: GuestListSnapshot,
) {
  // The tab is owned by the URL and the other filters by this state. Together
  // they are the table's filters, so the toolbar still reads one place.
  const [filters, setFilters] = useState<ColumnFiltersState>(tour?.filters ?? []);
  const columnFilters = useMemo(
    () => (tab === "all" ? filters : [...filters, { id: "status", value: tab }]),
    [filters, tab],
  );
  const onColumnFiltersChange = (updater: Updater<ColumnFiltersState>) => {
    const next = typeof updater === "function" ? updater(columnFilters) : updater;
    setFilters(next.filter((filter) => filter.id !== "status"));
  };

  // A tab decides which message to send. Search and the other filters only hide rows.
  // Tour navigation only previews other tabs. Keep the selection tied to its original tab.
  const owner = tour?.tab ?? tab;
  const [selectionTab, setSelectionTab] = useState(owner);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>(tour?.selection ?? {});
  const selectedCount = Object.keys(rowSelection).length;
  if (selectionTab !== owner) {
    setSelectionTab(owner);
    setRowSelection({});
  } else if (rows && selectedCount > 0) {
    const kept = rows.filter((row) => rowSelection[row._id] && (owner === "all" || tabOf(row) === owner));
    if (kept.length !== selectedCount) setRowSelection(Object.fromEntries(kept.map((row) => [row._id, true])));
  }

  return useTable({
    features,
    columns,
    data: rows ?? NO_ROWS,
    getRowId: (party) => party._id,
    meta,
    globalFilterFn: filterBySearch,
    // Headers toggle asc <-> desc only. The third click would otherwise drop the
    // list back to insertion order, which for a guest list reads as "broken".
    enableSortingRemoval: false,
    initialState: {
      globalFilter: tour?.search,
      sorting: tour?.sorting ?? [{ id: "party", desc: false }],
      columnVisibility: HIDDEN,
    },
    state: { columnFilters, rowSelection: tour ? {} : rowSelection },
    onColumnFiltersChange,
    onRowSelectionChange: setRowSelection,
  });
}

export type GuestListTableInstance = ReturnType<typeof useGuestListTable>;

function StatusCell({ party }: { party: PartyRow }) {
  const now = useNow();
  const status = statusOf(party, now);
  return (
    <div data-tour="status" className="flex min-w-0 flex-col items-start gap-1">
      <StatusPill status={status} />
      <StatusLine party={party} status={status} now={now} className="max-w-full" />
    </div>
  );
}

function DotsCell({ party }: { party: PartyRow }) {
  return <StatusDots dots={statusOf(party, useNow()).dots} />;
}

const nameOf = (party: PartyRow) => `${party.displayName} ${party.surname}`.trim();

function NextStepCell({
  party,
  meta,
  wide,
}: {
  party: PartyRow;
  meta: GuestListTableMeta | undefined;
  wide?: boolean;
}) {
  const next = statusOf(party, useNow()).next;
  return <NextStepButton next={next} name={nameOf(party)} wide={wide} onPress={() => meta?.onStep?.(party, next)} />;
}

const MENU_ITEM_CLASS = "h-8 text-[12.5px] focus:bg-[#F4F4F5] focus:text-[#18181B]";

function RowActions({
  party,
  meta,
  className,
}: {
  party: PartyRow;
  meta: GuestListTableMeta | undefined;
  className?: string;
}) {
  if (!meta) return null;

  const handleCopyLink = async () => {
    const url = `${meta.siteUrl.replace(/\/+$/, "")}/rsvp/${party.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Magic link copied", { description: url });
    } catch {
      // Clipboard access is denied outside a secure context, and over plain http
      // on a phone that is every time. Show the link so it can be copied by hand
      // rather than failing silently.
      toast.error("Could not reach the clipboard", { description: url });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`More for ${nameOf(party)}`}
        className={cn(
          "inline-flex size-8 items-center justify-center rounded-md text-[#71717A] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]",
          className,
        )}
      >
        <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={2} aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-36 bg-[#FFFFFF] text-[#18181B] ring-[#E4E4E7]">
        {/* The home page as this party sees it. By id, not token, so the preview never puts their link in a URL. */}
        <DropdownMenuItem
          className={MENU_ITEM_CLASS}
          render={<a href={`/?as=${party._id}`} target="_blank" rel="noopener" />}
        >
          Preview
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onClick={() => void handleCopyLink()}>
          Copy link
        </DropdownMenuItem>
        <DropdownMenuItem className={MENU_ITEM_CLASS} onClick={() => meta.onEdit(party)}>
          Edit
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * The table's own loading state.
 *
 * Renders the real chrome, the border, the lanes and the header row, with
 * placeholder bars where the cells go. The column widths come from the same
 * `columns` definition the live table uses, so the header does not jump sideways
 * when the rows arrive. A centred spinner would collapse the layout and then
 * rebuild it, which reads as the page breaking and repairing itself.
 */
export function GuestListTableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-x-auto rounded-[9px] border border-[#E4E4E7]" aria-busy>
      <table className="w-full table-fixed border-collapse" style={{ minWidth: TABLE_WIDTH }}>
        <colgroup>
          {shownColumns.map((column, index) => (
            <col key={column.id ?? index} style={{ width: column.meta?.width }} />
          ))}
        </colgroup>

        <thead>
          <tr className="h-[38px] bg-[#FAFAFA]">
            {shownColumns.map((column, index) => (
              <th
                key={column.id ?? index}
                scope="col"
                className={`px-3.5 text-[11px] font-medium tracking-[0.03em] text-[#71717A] uppercase ${
                  column.meta?.align === "right" ? "text-right" : "text-left"
                }`}
              >
                {typeof column.header === "string" ? column.header : null}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          <tr className="sr-only">
            <td colSpan={shownColumns.length}>Loading the guest list</td>
          </tr>
          {Array.from({ length: rows }, (_, row) => (
            <tr key={row} className="h-[64px] border-b border-[#F4F4F5] last:border-b-0">
              {shownColumns.map((column, index) => (
                <td key={column.id ?? index} className="px-3.5">
                  <SkeletonCell columnId={column.id} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Shaped per lane, because a row of identical grey bars does not read as a table. */
function SkeletonCell({ columnId }: { columnId: string | undefined }) {
  switch (columnId) {
    case "select":
      return <Skeleton className="size-4 rounded-[4px]" />;
    case "party":
      return (
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-3 w-[62%]" />
          <Skeleton className="h-2.5 w-[38%]" />
        </div>
      );
    case "seats":
      return <Skeleton className="h-3 w-6" />;
    case "invitedTo":
      return (
        <div className="flex items-center gap-1">
          <Skeleton className="h-[21px] w-14 rounded-[5px]" />
          <Skeleton className="h-[21px] w-14 rounded-[5px]" />
        </div>
      );
    case "status":
      return (
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-5 w-[60%] rounded-full" />
          <Skeleton className="h-2.5 w-[75%]" />
        </div>
      );
    case "actions":
      return <Skeleton className="ml-auto h-3 w-5" />;
    default:
      return <Skeleton className="h-3 w-[70%]" />;
  }
}

/** Rows on screen before the first append, and the size of every append after. */
const ROW_CHUNK = 60;

export type RowWindow = {
  visibleCount: number;
  hasMore: boolean;
  /** Called by the table when its sentinel scrolls into view. */
  showMore: () => void;
};

/**
 * Grows how many of the filtered rows are actually rendered as the reader
 * scrolls.
 *
 * Every row is already in memory, so nothing is fetched and there is nothing to
 * wait for — appending is a synchronous slice, and pretending otherwise with a
 * spinner would be theatre. The point is only to keep 400 table rows out of the
 * DOM until they are wanted.
 *
 * Called by the page rather than by `GuestListTable` so the footer can say how
 * many of how many are showing. The sentinel and its observer stay in the table,
 * which is the half that owns the DOM.
 */
export function useRowWindow(table: GuestListTableInstance): RowWindow {
  const total = table.getFilteredRowModel().rows.length;

  // Anything that changes which rows are shown, or their order, invalidates the
  // window — otherwise you filter down to three rows and keep staring at a
  // window sized for the previous set.
  const resetKey = JSON.stringify([table.state.sorting, table.state.columnFilters, table.state.globalFilter ?? ""]);

  const [visibleCount, setVisibleCount] = useState(ROW_CHUNK);
  const [windowKey, setWindowKey] = useState(resetKey);

  // Adjusting state during render, not in an effect: React re-runs this
  // component immediately with the reset value, so the table never paints one
  // frame of the stale window.
  if (windowKey !== resetKey) {
    setWindowKey(resetKey);
    setVisibleCount(ROW_CHUNK);
  }

  const showMore = useCallback(() => setVisibleCount((count) => count + ROW_CHUNK), []);

  return { visibleCount: Math.min(visibleCount, total), hasMore: visibleCount < total, showMore };
}

const SORT_GLYPH = { asc: "↑", desc: "↓" } as const;

/** Grows the window when its sentinel scrolls into view. */
function useSentinel<T extends Element>({ visibleCount, hasMore, showMore }: RowWindow) {
  const sentinelRef = useRef<T>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;

    // Re-created on every append: the sentinel element does not move in or out
    // of the tree, it just shifts down, so a long-lived observer would not fire
    // a second time. A generous margin keeps the next chunk ahead of the reader.
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) showMore();
      },
      { rootMargin: "400px" },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, showMore, visibleCount]);

  return sentinelRef;
}

export function GuestListTable({
  table,
  rowWindow,
  empty = "No parties match these filters.",
}: {
  table: GuestListTableInstance;
  rowWindow: RowWindow;
  empty?: string;
}) {
  const { visibleCount, hasMore } = rowWindow;
  const rows = table.getRowModel().rows.slice(0, visibleCount);
  const sentinelRef = useSentinel<HTMLTableRowElement>(rowWindow);
  const leafColumns = table.getVisibleLeafColumns();

  return (
    // The lanes are fixed. The ones that say where each party is come first and
    // fit a laptop; the details after them scroll sideways.
    <div data-tour="table" className="overflow-x-auto rounded-[9px] border border-[#E4E4E7]">
      <table className="w-full table-fixed border-collapse" style={{ minWidth: TABLE_WIDTH }}>
        <colgroup>
          {leafColumns.map((column) => (
            <col key={column.id} style={{ width: column.columnDef.meta?.width }} />
          ))}
        </colgroup>

        <thead>
          {table.getHeaderGroups().map((headerGroup) => (
            <tr key={headerGroup.id} className="h-[38px] bg-[#FAFAFA]">
              {headerGroup.headers.map((header) => {
                const sorted = header.column.getIsSorted();
                const alignRight = header.column.columnDef.meta?.align === "right";
                const label = header.isPlaceholder ? null : <table.FlexRender header={header} />;

                return (
                  <th
                    key={header.id}
                    scope="col"
                    aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : undefined}
                    className={cn(
                      "px-3.5 text-[11px] font-medium tracking-[0.03em] text-[#71717A] uppercase",
                      alignRight ? "text-right" : "text-left",
                    )}
                  >
                    {header.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 tracking-[0.03em] uppercase hover:text-[#18181B]"
                      >
                        {label}
                        <span aria-hidden className={sorted ? "text-[#18181B]" : "text-[#D4D4D8]"}>
                          {sorted ? SORT_GLYPH[sorted] : "↕"}
                        </span>
                      </button>
                    ) : (
                      label
                    )}
                  </th>
                );
              })}
            </tr>
          ))}
        </thead>

        <tbody>
          {rows.length === 0 ? (
            <tr className="h-[64px]">
              <td colSpan={leafColumns.length} className="px-3.5 text-[13px] text-[#A1A1AA]">
                {empty}
              </td>
            </tr>
          ) : null}

          {rows.map((row) => (
            <tr key={row.id} className="h-[64px] border-b border-[#F4F4F5] last:border-b-0 hover:bg-[#FCFCFC]">
              {row.getVisibleCells().map((cell) => (
                <td
                  key={cell.id}
                  className={cn(
                    "px-3.5 text-[13px]",
                    cell.column.columnDef.meta?.wrap ? "leading-[18px]" : "truncate",
                    cell.column.id === "actions" && "px-2 text-right",
                  )}
                >
                  <table.FlexRender cell={cell} />
                </td>
              ))}
            </tr>
          ))}

          {/* Sentinel, not a row: zero height and no border so it cannot disturb
              the row rhythm or the fixed lanes above it. */}
          {hasMore ? (
            <tr ref={sentinelRef} aria-hidden>
              <td colSpan={leafColumns.length} className="h-0 p-0" />
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

const sideOf = (party: PartyRow) => (party.who === "mutual" ? "Both sides" : `${WHO_LABEL[party.who]}'s side`);

/** "Laura's side · 2 seats · Wedding, Brunch", the line under a phone card's name. */
function cardFacts(party: PartyRow): string {
  const seats = `${party.headCount} ${party.headCount === 1 ? "seat" : "seats"}${party.plusOneAllowed ? " +1" : ""}`;
  const events = INVITE_EVENTS.filter((event) => party.invitedTo[event.key]).map((event) => event.label);
  return [sideOf(party), seats, events.length > 0 ? events.join(", ") : "No events"].join(" · ");
}

function PartyCard({
  party,
  meta,
  selected,
  onSelect,
}: {
  party: PartyRow;
  meta: GuestListTableMeta | undefined;
  selected: boolean;
  onSelect: (selected: boolean) => void;
}) {
  const now = useNow();
  const status = statusOf(party, now);
  return (
    <li
      className={cn(
        "flex flex-col gap-3 rounded-xl border bg-[#FFFFFF] p-3.5",
        selected ? "border-[1.5px] border-[#18181B]" : "border-[#E4E4E7]",
      )}
    >
      <div className="flex items-start gap-3">
        <Checkbox
          data-tour="select"
          aria-label={`Select ${nameOf(party)}`}
          checked={selected}
          disabled={meta?.selectionDisabled}
          onCheckedChange={(checked) => onSelect(checked)}
          className={cn(SELECTION_CHECKBOX_CLASS, "mt-px size-[22px] rounded-md")}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[16px] leading-[21px] font-semibold">
            <span>{party.displayName}</span>
            {party.surname ? <span> {party.surname}</span> : null}
          </span>
          <span className="text-[13px] leading-[18px] text-[#71717A]">{cardFacts(party)}</span>
        </div>
        <RowActions party={party} meta={meta} className="-mt-1 -mr-1.5" />
      </div>
      <div data-tour="progress" className="flex flex-col gap-2.5 pl-[34px]">
        <div data-tour="status" className="flex min-w-0 flex-col items-start gap-1">
          <StatusPill status={status} large />
          <StatusLine party={party} status={status} now={now} className="max-w-full text-[13px]" />
        </div>
        <LabelledDots dots={status.dots} />
      </div>
      <NextStepCell party={party} meta={meta} wide />
    </li>
  );
}

/**
 * The guest list on a phone: one card per party, the status and its button at
 * full width, instead of a table scrolled sideways. Same table state and the
 * same window as the table.
 */
export function GuestCardList({
  table,
  rowWindow,
  empty = "No parties match these filters.",
}: {
  table: GuestListTableInstance;
  rowWindow: RowWindow;
  empty?: string;
}) {
  const { visibleCount, hasMore } = rowWindow;
  const rows = table.getRowModel().rows.slice(0, visibleCount);
  const sentinelRef = useSentinel<HTMLDivElement>(rowWindow);
  const matching = table.getFilteredRowModel().rows.length;
  const selectedHere = table.getFilteredSelectedRowModel().rows.length;
  const meta = table.options.meta;

  return (
    <div className="flex flex-col gap-2.5">
      {matching > 0 ? (
        <label className="flex items-center gap-2.5 px-3.5 text-[13px] text-[#52525B]">
          <Checkbox
            aria-label={`Select all ${matching} matching parties`}
            checked={selectedHere === matching}
            indeterminate={selectedHere > 0 && selectedHere < matching}
            disabled={meta?.selectionDisabled}
            onCheckedChange={(checked) => table.toggleAllRowsSelected(checked)}
            className={cn(SELECTION_CHECKBOX_CLASS, "size-[22px] rounded-md")}
          />
          Select all {matching}
        </label>
      ) : (
        <p className="rounded-xl border border-[#E4E4E7] px-3.5 py-4 text-[13px] text-[#A1A1AA]">{empty}</p>
      )}
      <ul className="flex flex-col gap-2.5">
        {rows.map((row) => (
          <PartyCard
            key={row.id}
            party={row.original}
            meta={meta}
            selected={row.getIsSelected()}
            onSelect={(checked) => row.toggleSelected(checked)}
          />
        ))}
      </ul>
      {hasMore ? <div ref={sentinelRef} aria-hidden className="h-0" /> : null}
    </div>
  );
}
