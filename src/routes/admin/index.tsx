import {
  Cancel01Icon,
  FilterHorizontalIcon,
  MoreHorizontalIcon,
  PlusSignIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";

import type { GuestListTableInstance } from "@/components/admin/guest-list-table";
import type { PartyContactField } from "@/components/admin/party-form-dialog";
import type { PartyRow } from "@/components/admin/party-row";
import type {
  GuestTab,
  InvitedToFilter,
  InvitedViaFilter,
  LinkFilter,
  NextStep,
  WaveFilter,
  WhoFilter,
} from "@/lib/party-filters";

import { api } from "@/../convex/_generated/api";
import { AdminMultiSelect } from "@/components/admin/admin-multi-select";
import { BulkActionsBar } from "@/components/admin/bulk-actions-bar";
import { EmailComposerDialog, type EmailKind } from "@/components/admin/email-composer";
import { ColourKey } from "@/components/admin/guest-list-help";
import {
  GuestCardList,
  GuestListTable,
  GuestListTableSkeleton,
  useGuestListTable,
  useRowWindow,
} from "@/components/admin/guest-list-table";
import { TourLauncher, useTourTable } from "@/components/admin/guest-list-tour";
import { GuestTabs, TabHint } from "@/components/admin/guest-tabs";
import { ImportCsvDialog } from "@/components/admin/import-csv-dialog";
import { PartyFormDialog } from "@/components/admin/party-form-dialog";
import { PipelineView, useWide } from "@/components/admin/pipeline-view";
import { RecentSends } from "@/components/admin/recent-sends";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { csvFilename, partiesToCsv } from "@/lib/party-csv-export";
import { LINK_LABEL, WAVE_LABEL, WHO_LONG_LABEL } from "@/lib/party-labels";
import { type AdminTab, AdminSearchSchema, type AdminView } from "@/lib/schemas/admin-search";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({ validateSearch: AdminSearchSchema, component: GuestListPage });

const SITE_URL = import.meta.env.VITE_SITE_URL ?? "";

const WAVE_OPTIONS: readonly { value: WaveFilter; label: string }[] = (Object.keys(WAVE_LABEL) as WaveFilter[]).map(
  (value) => ({ value, label: WAVE_LABEL[value] }),
);

const WHO_OPTIONS: readonly { value: WhoFilter; label: string }[] = (Object.keys(WHO_LONG_LABEL) as WhoFilter[]).map(
  (value) => ({ value, label: WHO_LONG_LABEL[value] }),
);

const LINK_OPTIONS: readonly { value: LinkFilter; label: string }[] = (Object.keys(LINK_LABEL) as LinkFilter[]).map(
  (value) => ({ value, label: LINK_LABEL[value] }),
);

const INVITED_TO_OPTIONS: readonly { value: InvitedToFilter; label: string }[] = [
  { value: "preWedding", label: "Pre-wedding" },
  { value: "wedding", label: "Wedding" },
  { value: "brunch", label: "Brunch" },
  { value: "none", label: "Not invited yet" },
];

const INVITED_VIA_OPTIONS: readonly { value: InvitedViaFilter; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "none", label: "Not sent yet" },
];

/** The dropdowns behind Filters, each one column's filter. */
const FILTERS: readonly {
  columnId: string;
  label: string;
  options: readonly { value: string; label: string }[];
  emptyLabel: string;
  unitLabel: string;
}[] = [
  { columnId: "wave", label: "Wave", options: WAVE_OPTIONS, emptyLabel: "All waves", unitLabel: "waves" },
  // "selected" rather than a noun: the values are three people and two couples,
  // so "2 people" would be a lie half the time.
  { columnId: "whose", label: "Whose", options: WHO_OPTIONS, emptyLabel: "Anyone's", unitLabel: "selected" },
  { columnId: "whereFrom", label: "Link", options: LINK_OPTIONS, emptyLabel: "Any link", unitLabel: "links" },
  {
    columnId: "invitedTo",
    label: "Invited to",
    options: INVITED_TO_OPTIONS,
    emptyLabel: "Any invite",
    unitLabel: "invites",
  },
  {
    columnId: "invitedVia",
    label: "Invited via",
    options: INVITED_VIA_OPTIONS,
    emptyLabel: "Any channel",
    unitLabel: "selected",
  },
];

const EMPTY_TAB: Record<AdminTab, string> = {
  needInviting: "Everyone has an invitation.",
  waiting: "Nobody is waiting on a reply.",
  problems: "No problems. Every invitation got through.",
  replied: "Nobody has replied yet.",
  all: "No parties yet. Add one, or import the guest sheet.",
};

/**
 * Reads a column's filter out of table state rather than mirroring it in React
 * state. One owner, so the dropdown can never disagree with the rows on screen.
 */
function columnFilterValues<T extends string>(table: GuestListTableInstance, columnId: string): T[] {
  const active = table.state.columnFilters.find((filter) => filter.id === columnId);
  return Array.isArray(active?.value) ? (active.value as T[]) : [];
}

function setColumnFilterValues(table: GuestListTableInstance, columnId: string, values: readonly string[]) {
  // Cleared with `undefined`, never `[]`: an empty set left in filter state
  // would be a filter that matches nothing.
  table.getColumn(columnId)?.setFilterValue(values.length === 0 ? undefined : [...values]);
}

type ComposerTarget = { partyIds: PartyRow["_id"][]; kind: EmailKind; emailOnly: boolean };

function GuestListPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { admin } = Route.useRouteContext();
  const view: AdminView = search.view ?? "table";
  // The board has lanes of its own, so the tabs only shape the table.
  const tab: AdminTab = view === "board" ? "all" : (search.tab ?? "all");
  const wide = useWide();
  const data = useQuery(api.admin.listParties, {});

  const [editing, setEditing] = useState<PartyRow | null>(null);
  const [editFocus, setEditFocus] = useState<PartyContactField | undefined>();
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [composer, setComposer] = useState<ComposerTarget>({ partyIds: [], kind: "invite", emailOnly: false });
  const [composerOpen, setComposerOpen] = useState(false);
  const bulkUpdateParties = useMutation(api.admin.bulkUpdateParties);
  const bulkDeleteParties = useMutation(api.admin.bulkDeleteParties);
  const markInvitedOnWhatsApp = useMutation(api.admin.markInvitedOnWhatsApp);
  const unmarkInvitedOnWhatsApp = useMutation(api.admin.unmarkInvitedOnWhatsApp);

  const openForm = (party: PartyRow | null, focus?: PartyContactField) => {
    setEditing(party);
    setEditFocus(focus);
    setFormOpen(true);
  };

  const openComposer = (partyIds: PartyRow["_id"][], kind: EmailKind, emailOnly = false) => {
    setComposer({ partyIds, kind, emailOnly });
    setComposerOpen(true);
  };

  const handleStep = (party: PartyRow, step: NextStep) => {
    switch (step.kind) {
      case "sendInvitation":
        return openComposer([party._id], "invite");
      case "sendReminder":
        return openComposer([party._id], "reminder");
      case "tryEmail":
        return openComposer([party._id], "invite", true);
      case "checkContact":
        return openForm(party, step.channel === "email" ? "contactEmail" : "contactPhone");
      case "fixEmail":
        return openForm(party, "contactEmail");
      case "addContact":
        return openForm(party, "contactPhone");
    }
  };

  const tourTable = useTourTable();
  const table = useGuestListTable(
    data?.rows,
    { siteUrl: SITE_URL, selectionDisabled: bulkBusy, onEdit: (party) => openForm(party), onStep: handleStep },
    tab,
    tourTable,
  );

  const handleExport = () => {
    // The filtered model, not the page on screen: exporting what you filtered to
    // is the point, and the rows are already in the browser.
    const rows = table.getFilteredRowModel().rows.map((row) => row.original);
    try {
      const blob = new Blob([partiesToCsv(rows, SITE_URL || window.location.origin)], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = csvFilename(new Date());
      anchor.click();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${rows.length} parties`);
    } catch (error) {
      toast.error("Export failed", { description: error instanceof Error ? error.message : "Unknown error" });
    }
  };

  const rowWindow = useRowWindow(table);

  const stats = data?.stats;
  const total = data?.rows.length ?? 0;
  const filteredRows = table.getFilteredRowModel().rows;
  const matching = filteredRows.length;
  const searching = (table.state.globalFilter ?? "") !== "";
  const activeFilters = FILTERS.filter((filter) => columnFilterValues(table, filter.columnId).length > 0);

  // Each tab's count under the search and every other filter, so a count always
  // matches the rows its tab shows.
  const statusColumn = table.getColumn("status");
  const perTab = data === undefined ? undefined : statusColumn?.getFacetedUniqueValues();
  const counts: Record<AdminTab, number> | undefined = perTab && {
    needInviting: perTab.get("needInviting" satisfies GuestTab) ?? 0,
    waiting: perTab.get("waiting" satisfies GuestTab) ?? 0,
    problems: perTab.get("problems" satisfies GuestTab) ?? 0,
    replied: perTab.get("replied" satisfies GuestTab) ?? 0,
    all: statusColumn?.getFacetedRowModel().rows.length ?? 0,
  };
  const selectedCount = table.getSelectedRowModel().rows.length;

  const toolbar = (
    <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
      <div data-tour="search" className="relative w-full sm:w-[320px]">
        <HugeiconsIcon
          icon={Search01Icon}
          size={15}
          strokeWidth={1.6}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[#71717A]"
        />
        <Input
          type="search"
          value={table.state.globalFilter ?? ""}
          onChange={(event) => table.setGlobalFilter(event.target.value)}
          placeholder="Search by name"
          aria-label="Search by name"
          className="h-10 w-full pl-9 text-[14px] sm:h-9 sm:text-[13px]"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Popover>
          <PopoverTrigger
            className={cn(
              "inline-flex h-9 items-center gap-2 rounded-md border bg-[#FFFFFF] px-3 text-[13px] font-medium outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]",
              activeFilters.length > 0 ? "border-[#A1A1AA]" : "border-[#E4E4E7]",
            )}
          >
            <HugeiconsIcon icon={FilterHorizontalIcon} size={15} strokeWidth={1.6} aria-hidden />
            {activeFilters.length > 0 ? `Filters (${activeFilters.length})` : "Filters"}
          </PopoverTrigger>
          <PopoverContent align="start" aria-label="Filters" className="w-[300px] gap-3 bg-[#FFFFFF] ring-[#E4E4E7]">
            {FILTERS.map((filter) => (
              <div key={filter.columnId} className="flex flex-col gap-1.5">
                <span className="text-[12px] text-[#71717A]">{filter.label}</span>
                <AdminMultiSelect
                  value={columnFilterValues(table, filter.columnId)}
                  onChange={(values) => setColumnFilterValues(table, filter.columnId, values)}
                  options={filter.options}
                  emptyLabel={filter.emptyLabel}
                  unitLabel={filter.unitLabel}
                  aria-label={filter.label}
                  className="w-full"
                />
              </div>
            ))}
          </PopoverContent>
        </Popover>
        {activeFilters.map((filter) => {
          const values = columnFilterValues(table, filter.columnId);
          const labels = values.map((value) => filter.options.find((option) => option.value === value)?.label ?? value);
          return (
            <span
              key={filter.columnId}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E4E4E7] bg-[#FAFAFA] pr-1 pl-3 text-[12.5px]"
            >
              <span className="text-[#71717A]">{filter.label}:</span> {labels.join(", ")}
              <button
                type="button"
                aria-label={`Remove the ${filter.label} filter`}
                onClick={() => setColumnFilterValues(table, filter.columnId, [])}
                className="flex size-6 items-center justify-center rounded-full text-[#71717A] hover:bg-[#E4E4E7] hover:text-[#18181B]"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2} aria-hidden />
              </button>
            </span>
          );
        })}
        {activeFilters.length > 0 || searching ? (
          <button
            type="button"
            onClick={() => {
              table.setColumnFilters([]);
              table.setGlobalFilter("");
            }}
            className="h-8 shrink-0 rounded-md px-2 text-[12.5px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Clear
          </button>
        ) : null}
      </div>
      {data === undefined ? null : (
        <p className="text-[12.5px] text-[#71717A] sm:ml-auto" style={{ fontVariantNumeric: "tabular-nums" }}>
          {matching === total ? `Showing all ${total}` : `Showing ${matching} of ${total}`}
        </p>
      )}
    </div>
  );

  return (
    // On a wide screen the board owns the rest of the viewport and each lane
    // scrolls on its own, so the page is held to the height below the header.
    <div
      className={cn(
        "flex flex-1 flex-col",
        view === "board" && "md:h-[calc(100dvh-60px)] md:flex-none md:overflow-hidden",
      )}
    >
      <div className="flex shrink-0 flex-col gap-5 px-4 pt-5 sm:px-8 sm:pt-6">
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 sm:flex sm:items-start sm:justify-between">
          <div className="contents min-w-0 flex-col gap-1 sm:flex">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.01em]">Guest list</h1>
            <div className="col-span-2 row-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#71717A]">
              {stats ? (
                <span style={{ fontVariantNumeric: "tabular-nums" }}>
                  {stats.parties} parties · up to {stats.maximumGuests} guests
                </span>
              ) : (
                <Skeleton className="h-3.5 w-40" />
              )}
              <span aria-hidden className="hidden sm:inline">
                ·
              </span>
              <ColourKey />
              {view === "table" && data ? (
                <TourLauncher
                  section={tab}
                  table={{
                    tab,
                    filters: table.state.columnFilters.filter((filter) => filter.id !== "status"),
                    search: table.state.globalFilter,
                    sorting: table.state.sorting,
                    selection: table.state.rowSelection,
                  }}
                />
              ) : null}
            </div>
          </div>
          <div data-tour="add" className="flex shrink-0 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Page menu"
                className="inline-flex size-[34px] items-center justify-center rounded-md border border-[#E4E4E7] bg-[#FFFFFF] text-[#3F3F46] outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]"
              >
                <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={2} aria-hidden />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-auto min-w-40 bg-[#FFFFFF] text-[#18181B] ring-[#E4E4E7]">
                <DropdownMenuItem className="h-8 text-[13px]" onClick={() => setImportOpen(true)}>
                  Import CSV
                </DropdownMenuItem>
                <DropdownMenuItem className="h-8 text-[13px]" disabled={data === undefined} onClick={handleExport}>
                  Export CSV
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="h-8 text-[13px]"
                  onClick={() =>
                    void navigate({ search: (prev) => ({ ...prev, view: view === "board" ? undefined : "board" }) })
                  }
                >
                  {view === "board" ? "Table view" : "Board view"}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <button
              type="button"
              onClick={() => openForm(null)}
              className="inline-flex h-[34px] items-center gap-1.5 rounded-md border border-[#E4E4E7] bg-[#FFFFFF] px-3 text-[13px] font-medium outline-none hover:bg-[#F4F4F5] focus-visible:ring-2 focus-visible:ring-[#A1A1AA]"
            >
              <HugeiconsIcon icon={PlusSignIcon} size={14} strokeWidth={1.8} aria-hidden />
              Add party
            </button>
          </div>
        </div>

        <RecentSends running />
      </div>

      {view === "board" ? (
        <section aria-label="Board" className="flex min-h-0 flex-1 flex-col gap-3 pt-5">
          <div className="px-4 sm:px-8">{toolbar}</div>
          {/* Until the parties load, every id looks filtered out and the board would draw empty lanes. */}
          <PipelineView
            visibleIds={data === undefined ? undefined : new Set(filteredRows.map((row) => row.original._id))}
          />
        </section>
      ) : (
        <section className={cn("flex flex-1 flex-col gap-3 px-4 pt-4 pb-8 sm:px-8", selectedCount > 0 && "pb-28")}>
          <GuestTabs
            value={tab}
            counts={counts}
            onChange={(next) => {
              void navigate({ search: (prev) => ({ ...prev, tab: next === "all" ? undefined : next }) });
            }}
          >
            {data === undefined ? null : (
              <TabHint
                tab={tab}
                count={matching}
                onSend={(kind) =>
                  openComposer(
                    filteredRows.map((row) => row.original._id),
                    kind,
                  )
                }
              />
            )}
            <div className="pt-2">{toolbar}</div>
            {data === undefined ? (
              <GuestListTableSkeleton />
            ) : (
              <>
                {wide ? (
                  <GuestListTable
                    table={table}
                    rowWindow={rowWindow}
                    empty={activeFilters.length > 0 || searching ? undefined : EMPTY_TAB[tab]}
                  />
                ) : (
                  <GuestCardList
                    table={table}
                    rowWindow={rowWindow}
                    empty={activeFilters.length > 0 || searching ? undefined : EMPTY_TAB[tab]}
                  />
                )}
                {rowWindow.hasMore ? (
                  <p className="text-[12px] text-[#71717A]" style={{ fontVariantNumeric: "tabular-nums" }}>
                    Showing {rowWindow.visibleCount} of {matching}. Scroll for more.
                  </p>
                ) : null}
              </>
            )}
          </GuestTabs>
          <BulkActionsBar
            table={table}
            busy={bulkBusy}
            onBusyChange={setBulkBusy}
            updateParties={bulkUpdateParties}
            deleteParties={bulkDeleteParties}
            markWhatsApp={markInvitedOnWhatsApp}
            unmarkWhatsApp={unmarkInvitedOnWhatsApp}
            sendKind={tab === "waiting" ? "reminder" : "invite"}
            onSend={(parties) =>
              openComposer(
                parties.map((party) => party._id),
                tab === "waiting" ? "reminder" : "invite",
              )
            }
          />
        </section>
      )}

      <PartyFormDialog party={editing} focus={editFocus} open={formOpen} onOpenChange={setFormOpen} />
      <ImportCsvDialog open={importOpen} onOpenChange={setImportOpen} />
      <EmailComposerDialog
        partyIds={composer.partyIds}
        initialKind={composer.kind}
        emailOnly={composer.emailOnly}
        sender={admin.status === "ok" ? admin.user : undefined}
        open={composerOpen}
        onOpenChange={setComposerOpen}
        onWatchWaiting={() => {
          setComposerOpen(false);
          table.resetRowSelection(true);
          void navigate({ search: (prev) => ({ ...prev, view: undefined, tab: "waiting" }) });
        }}
      />
    </div>
  );
}
