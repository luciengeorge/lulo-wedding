import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import type { CampaignSummary } from "./email-composer";

import { EmailComposerDialog, progressText, progressTitle, skippedLines } from "./email-composer";

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  actions: {} as Record<string, ReturnType<typeof vi.fn>>,
  mutations: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const name = (ref: Parameters<typeof getFunctionName>[0]) => getFunctionName(ref).split(":")[1];
  return {
    useQuery: (ref: Parameters<typeof getFunctionName>[0], args: unknown) => mocks.query(name(ref), args),
    useAction: (ref: Parameters<typeof getFunctionName>[0]) => mocks.actions[name(ref)],
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => mocks.mutations[name(ref)],
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function campaign(overrides: Partial<CampaignSummary> = {}): CampaignSummary {
  return {
    campaignId: "c1" as CampaignSummary["campaignId"],
    kind: "invite",
    createdAt: 1,
    createdBy: "laura@example.com",
    total: 20,
    status: "done",
    sent: 20,
    uncertain: 0,
    failed: 0,
    stopped: 0,
    skipped: [],
    remaining: 0,
    ...overrides,
  };
}

const skippedAmal = { displayName: "Amal", surname: "Khalil", reason: "replied" as const };

describe("a run's progress", () => {
  it("reads All sent only when everyone got it", () => {
    expect(progressTitle(campaign(), "invite")).toBe("All sent");
    expect(progressText(campaign())).toBe("20 sent");
  });

  it("keeps a party skipped at send time apart from the rest, and finishes rather than all-sends", () => {
    const run = campaign({ sent: 19, skipped: [skippedAmal] });
    expect(progressTitle(run, "invite")).toBe("Finished");
    expect(progressText(run)).toBe("19 sent · 1 skipped at send time");
    expect(skippedLines(run)).toEqual(["Amal Khalil: Already replied"]);
  });

  it("says Finished when something failed", () => {
    expect(progressTitle(campaign({ sent: 19, failed: 1 }), "reminder")).toBe("Finished");
  });

  it("says Finished and names the parties that may not have gone", () => {
    const run = campaign({ sent: 19, uncertain: 1, channel: "whatsapp" });
    expect(progressTitle(run, "invite")).toBe("Finished");
    expect(progressText(run)).toBe("19 sent · 1 may not have gone");
  });

  it("counts only Stop as not sent, and only pending ones as left", () => {
    const stopped = campaign({ status: "cancelled", sent: 4, stopped: 15, skipped: [skippedAmal] });
    expect(progressTitle(stopped, "invite")).toBe("Stopped");
    expect(progressText(stopped)).toBe("Stopped: 4 sent · 15 not sent · 1 skipped at send time");

    const sending = campaign({ status: "sending", sent: 5, remaining: 14, skipped: [skippedAmal] });
    expect(progressTitle(sending, "reminder")).toBe("Sending the reminder");
    expect(progressText(sending)).toBe("5 of 20 sent · 1 skipped at send time");
  });
});

const ids = ["p1", "p2"] as Id<"parties">[];
const [rae, amal, noor] = ["p1", "p2", "p3"] as Id<"parties">[];
const NOW = new Date(2026, 11, 4, 18, 0).getTime();
const TOMORROW_2130 = new Date(2026, 11, 5, 21, 30).getTime();

type Row = { partyId: Id<"parties">; displayName: string; surname: string };
const row = (partyId: Id<"parties">, displayName: string): Row => ({ partyId, displayName, surname: "Haddad" });
const recipient = (partyId: Id<"parties">, displayName: string, number?: string) => ({
  ...row(partyId, displayName),
  email: number ? "" : "rae@example.com",
  ...(number ? { number } : {}),
});
const skip = (partyId: Id<"parties">, displayName: string, reason: string, number?: string) => ({
  ...row(partyId, displayName),
  reason,
  ...(number ? { number } : {}),
});
const plan = (overrides: Record<string, unknown> = {}) => ({ recipients: [], skipped: [], missing: 0, ...overrides });

describe("EmailComposerDialog", () => {
  const prepareArgs = vi.fn();
  let prepared: unknown;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    prepareArgs.mockReset();
    prepared = plan({ recipients: [recipient(rae, "Rae & Cherif"), recipient(amal, "Amal")] });
    mocks.query.mockReset();
    mocks.query.mockImplementation((name: string, args: unknown) => {
      if (name === "prepareCampaign") {
        if (args === "skip") return undefined;
        prepareArgs(args);
        return prepared;
      }
      if (name === "preview") {
        return args === "skip"
          ? undefined
          : {
              displayName: "Rae & Cherif",
              events: ["the Wedding on Saturday 17 July 2027"],
              replyBy: "Please reply when you can.",
              imageUrl: "https://example.com/invite.jpg",
            };
      }
      if (name === "campaigns") return [];
      return undefined;
    });
    mocks.actions = {
      previewEmail: vi.fn().mockResolvedValue({ subject: "You are invited", html: "<p>Hello</p>" }),
      whatsAppAccount: vi.fn().mockResolvedValue({ limit: 250, quality: "green" }),
      sendTestWhatsApp: vi.fn().mockResolvedValue({ ok: true }),
      startWhatsAppCampaign: vi.fn().mockResolvedValue({ campaignId: "c1" }),
    };
    mocks.mutations = {
      startCampaign: vi.fn().mockResolvedValue({ campaignId: "c1" }),
      sendTestEmail: vi.fn(),
      cancelCampaign: vi.fn(),
    };
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderComposer(initialKind?: "invite" | "reminder") {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <EmailComposerDialog partyIds={ids} initialKind={initialKind} open onOpenChange={vi.fn()} />
      </QueryClientProvider>,
    );
  }

  const channelGroup = () => screen.getByRole("radiogroup", { name: "Channel" });
  const recipients = () => screen.getByRole("region", { name: "Recipients" });

  async function switchToWhatsApp() {
    renderComposer();
    fireEvent.click(within(channelGroup()).getByRole("radio", { name: "WhatsApp" }));
    await screen.findByText(/up to 250 people a day/);
  }

  it("opens on email with both radiogroups, and asks for parties with no channel named", () => {
    renderComposer();

    expect(within(channelGroup()).getByRole("radio", { name: "Email" })).toHaveAttribute("aria-checked", "true");
    expect(within(channelGroup()).getByRole("radio", { name: "WhatsApp" })).toHaveAttribute("aria-checked", "false");
    const kinds = screen.getByRole("radiogroup", { name: "Message" });
    expect(within(kinds).getByRole("radio", { name: "Invitation" })).toHaveAttribute("aria-checked", "true");
    expect(within(kinds).getByRole("radio", { name: "Reminder" })).toHaveAttribute("aria-checked", "false");

    expect(recipients()).toHaveTextContent("2 parties will get the invitation");
    expect(screen.getByRole("button", { name: "Send to 2 parties" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Send me a test" })).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Send a test" })).not.toBeInTheDocument();
    expect(prepareArgs).toHaveBeenLastCalledWith({ kind: "invite", partyIds: ids, includeAlreadySent: false });
  });

  it("keeps the email wording for skipped parties", () => {
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif")],
      skipped: [skip(amal, "Amal", "noEmail")],
    });
    renderComposer();

    expect(screen.getByText("1 skipped")).toBeInTheDocument();
    expect(screen.queryByText(/left out/)).not.toBeInTheDocument();
    expect(screen.getByText("No email address")).toBeInTheDocument();
  });

  it("switches to WhatsApp: its own UI, the same kind picker, and the account's limit sent with the plan", async () => {
    await switchToWhatsApp();

    expect(within(channelGroup()).getByRole("radio", { name: "WhatsApp" })).toHaveAttribute("aria-checked", "true");
    const kinds = screen.getByRole("radiogroup", { name: "Message" });
    expect(within(kinds).getByRole("radio", { name: "Invitation" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText(/Number quality:/)).toHaveTextContent("Number quality: Green · up to 250 people a day");
    expect(screen.getByRole("heading", { name: "WhatsApp 2 parties" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Send a test" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send me a test" })).not.toBeInTheDocument();
    expect(screen.getByRole("figure", { name: "WhatsApp message" })).toHaveTextContent("Dear Rae & Cherif,");
    expect(screen.queryByTitle("Email preview")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith({
        kind: "invite",
        partyIds: ids,
        includeAlreadySent: false,
        channel: "whatsapp",
        limit: 250,
      }),
    );
  });

  it("sends a reminder on WhatsApp: the plan asks for it, the preview shows the reminder without a card, the test sends it", async () => {
    await switchToWhatsApp();
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Message" })).getByRole("radio", { name: "Reminder" }),
    );

    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "reminder", channel: "whatsapp" })),
    );
    const bubble = screen.getByRole("figure", { name: "WhatsApp message" });
    expect(bubble).toHaveTextContent("Hi Rae & Cherif, a gentle nudge from Laura & Lucien.");
    expect(within(bubble).queryByRole("img")).not.toBeInTheDocument();
    expect(within(bubble).queryByText("Card not drawn yet")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Test number"), { target: { value: "+14165550199" } });
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await waitFor(() =>
      expect(mocks.actions.sendTestWhatsApp).toHaveBeenCalledWith({
        partyId: rae,
        to: "+14165550199",
        kind: "reminder",
      }),
    );
  });

  it("offers to remind again the parties reminded in the last 7 days, on either channel", async () => {
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif")],
      skipped: [skip(amal, "Amal", "remindedRecently")],
    });
    renderComposer("reminder");

    expect(screen.getByText("Reminded in the last 7 days")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Also remind the 1 party reminded in the last 7 days" }));
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "reminder", includeAlreadySent: true }),
      ),
    );
    expect(screen.queryByRole("checkbox", { name: /Send again/ })).not.toBeInTheDocument();
  });

  it("holds the plan back until the account has answered", async () => {
    let answer: (value: { limit: number; quality: "green" }) => void = () => {};
    mocks.actions.whatsAppAccount.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderComposer();

    fireEvent.click(within(channelGroup()).getByRole("radio", { name: "WhatsApp" }));
    expect(prepareArgs).not.toHaveBeenCalledWith(expect.objectContaining({ channel: "whatsapp" }));

    answer({ limit: 1000, quality: "green" });
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(expect.objectContaining({ channel: "whatsapp", limit: 1000 })),
    );
  });

  it("counts numbers and distinct parties apart when one party has two numbers", async () => {
    prepared = plan({
      recipients: [
        recipient(rae, "Rae & Cherif", "+14165550123"),
        recipient(rae, "Rae & Cherif", "+16475550124"),
        recipient(amal, "Amal", "+19055550125"),
      ],
    });
    await switchToWhatsApp();

    expect(recipients()).toHaveTextContent("3 numbers in 2 parties will get the invitation");
    expect(screen.getByRole("button", { name: "Send to 3 numbers" })).toBeEnabled();
    expect(screen.getByText("+1 416 555 0123, +1 647 555 0124")).toBeInTheDocument();
  });

  it("says number and party in the singular for one of each", async () => {
    prepared = plan({ recipients: [recipient(rae, "Rae & Cherif", "+14165550123")] });
    await switchToWhatsApp();

    expect(recipients()).toHaveTextContent("1 number in 1 party will get the invitation");
    expect(screen.getByRole("button", { name: "Send to 1 number" })).toBeEnabled();
  });

  it("groups who was left out by reason, and shows an unreadable number as typed", async () => {
    const typed = "+14165550123 ext 5";
    prepared = plan({
      recipients: [recipient(noor, "Noor", "+19055550125")],
      skipped: [
        skip(rae, "Rae & Cherif", "noPhone"),
        skip(amal, "Amal", "noPhone"),
        skip(amal, "Amal", "unreadablePhone", typed),
        skip(noor, "Noor", "usNumber", "+14165550123"),
        skip(noor, "Noor", "alreadySent", "+16475550124"),
      ],
    });
    await switchToWhatsApp();

    expect(screen.getByText("5 left out")).toBeInTheDocument();
    expect(screen.queryByText(/skipped$/)).not.toBeInTheDocument();
    const count = (label: string | RegExp) => screen.getByText(label).closest("summary");
    expect(count("No phone number")).toHaveTextContent("No phone number2");
    expect(count("Phone number could not be read")).toHaveTextContent("Phone number could not be read1");
    expect(count(/^US number/)).toHaveTextContent("1");
    expect(count("Already has this invitation")).toHaveTextContent("1");
    expect(screen.queryByText("Already emailed this invitation")).not.toBeInTheDocument();
    expect(screen.getByText(typed)).toBeInTheDocument();
    expect(screen.queryByText(/ext\. 5/)).not.toBeInTheDocument();
    expect(screen.getByText("+1 416 555 0123")).toBeInTheDocument();
  });

  it("shows how many go now and how many later, once, until the couple confirm", async () => {
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif", "+14165550123"), recipient(amal, "Amal", "+16475550124")],
      split: { now: 1, later: 1, firstLaterAt: TOMORROW_2130 },
    });
    await switchToWhatsApp();

    expect(screen.getAllByText("1 goes now. 1 goes tomorrow from 21:30.")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Send to 2 numbers" }));
    const confirm = screen.getByRole("group", { name: "Confirm" });
    expect(confirm).toHaveTextContent("Send the invitation on WhatsApp to 2 numbers?");
    expect(confirm).toHaveTextContent("1 goes now. 1 goes tomorrow from 21:30.");
  });

  it("leaves the split line out when nobody is left to send to", async () => {
    prepared = plan({ skipped: [skip(rae, "Rae & Cherif", "noPhone")], split: { now: 0, later: 0 } });
    await switchToWhatsApp();

    expect(screen.queryByText(/go now/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send to 0 numbers" })).toBeDisabled();
  });

  it("starts a WhatsApp run through the action, not the email mutation", async () => {
    prepared = plan({ recipients: [recipient(rae, "Rae & Cherif", "+14165550123")], split: { now: 1, later: 0 } });
    await switchToWhatsApp();

    fireEvent.click(screen.getByRole("button", { name: "Send to 1 number" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, send to 1 number" }));

    await waitFor(() =>
      expect(mocks.actions.startWhatsAppCampaign).toHaveBeenCalledWith({
        kind: "invite",
        partyIds: ids,
        includeAlreadySent: false,
        clientRequestId: expect.any(String),
      }),
    );
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  async function startWhatsAppRun(run: CampaignSummary) {
    const base = mocks.query.getMockImplementation()!;
    mocks.query.mockImplementation((name: string, args: unknown) => (name === "campaigns" ? [run] : base(name, args)));
    prepared = plan({ recipients: [recipient(rae, "Rae & Cherif", "+14165550123")], split: { now: 1, later: 0 } });
    await switchToWhatsApp();
    fireEvent.click(screen.getByRole("button", { name: "Send to 1 number" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, send to 1 number" }));
    const progress = await screen.findByRole("region", { name: "Progress" });
    const counts = Object.fromEntries(
      within(progress)
        .getAllByRole("term")
        .map((term) => [term.textContent, term.nextElementSibling?.textContent]),
    );
    return { progress, counts };
  }

  it("follows a WhatsApp run with delivered and read beside sent, and what still waits", async () => {
    const { progress, counts } = await startWhatsAppRun(
      campaign({
        channel: "whatsapp",
        status: "sending",
        total: 10,
        sent: 6,
        delivered: 5,
        read: 2,
        failed: 1,
        remaining: 3,
      }),
    );

    expect(counts).toEqual({ Sent: "6", Delivered: "5", Read: "2", Skipped: "0", Failed: "1", Waiting: "3" });
    expect(progress).toHaveTextContent("Delivered and Read are part of Sent.");
    expect(within(progress).queryByRole("note")).not.toBeInTheDocument();
  });

  it.each([
    ["spam", "Stopped by itself: Meta held back several messages in a row."],
    ["quality", "Stopped by itself: Meta marked the number's quality low."],
  ] as const)("says why a WhatsApp run stopped by itself (%s)", async (stopReason, why) => {
    const { progress, counts } = await startWhatsAppRun(
      campaign({ channel: "whatsapp", status: "cancelled", total: 10, sent: 4, delivered: 4, stopped: 6, stopReason }),
    );

    expect(counts).toMatchObject({ Sent: "4", Stopped: "6" });
    expect(counts).not.toHaveProperty("Waiting");
    expect(within(progress).getByRole("note")).toHaveTextContent(why);
  });

  it("starts an email run through the mutation", async () => {
    renderComposer();

    fireEvent.click(screen.getByRole("button", { name: "Send to 2 parties" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, send to 2 parties" }));

    await waitFor(() => expect(mocks.mutations.startCampaign).toHaveBeenCalledTimes(1));
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
  });

  it("on a refusal turns Send off, shows why, and still lets a test go", async () => {
    const refusal = "That is 501 numbers, and one run sends to 500 at most. Choose fewer parties.";
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif", "+14165550123"), recipient(amal, "Amal", "+16475550124")],
      refusal,
    });
    await switchToWhatsApp();

    expect(screen.getByRole("note")).toHaveTextContent(refusal);
    expect(screen.getByRole("button", { name: "Send to 2 numbers" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Test number"), { target: { value: "+14165550199" } });
    expect(screen.getByRole("button", { name: "Send test" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await waitFor(() =>
      expect(mocks.actions.sendTestWhatsApp).toHaveBeenCalledWith({ partyId: rae, to: "+14165550199", kind: "invite" }),
    );
    expect(screen.queryByRole("button", { name: "Draw cards" })).not.toBeInTheDocument();
  });

  it("offers Draw cards while cards are not ready", async () => {
    mocks.mutations.redrawCards = vi.fn().mockResolvedValue(1);
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif", "+14165550123")],
      refusal: "1 card not ready. Press Draw cards, then try again in a minute. Test sends still work.",
      cardsNotReady: 1,
    });
    await switchToWhatsApp();

    expect(screen.getByRole("note")).toHaveTextContent("1 card not ready");
    expect(screen.getByRole("button", { name: "Send to 1 number" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Draw cards" }));
    await waitFor(() => expect(mocks.mutations.redrawCards).toHaveBeenCalledWith({}));
    expect(await screen.findByRole("button", { name: /Drawing cards…/ })).toBeDisabled();
  });

  it("clears the send-again box when the channel changes", async () => {
    prepared = plan({
      recipients: [recipient(rae, "Rae & Cherif", "+14165550123")],
      skipped: [skip(amal, "Amal", "alreadySent", "+16475550124")],
    });
    renderComposer();

    fireEvent.click(screen.getByRole("checkbox", { name: "Send again to parties already emailed it" }));
    expect(screen.getByRole("checkbox")).toBeChecked();
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(expect.objectContaining({ includeAlreadySent: true })),
    );

    fireEvent.click(within(channelGroup()).getByRole("radio", { name: "WhatsApp" }));
    const again = await screen.findByRole("checkbox", { name: "Send again to numbers already sent it" });
    expect(again).not.toBeChecked();
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ channel: "whatsapp", includeAlreadySent: false }),
      ),
    );
  });
});
