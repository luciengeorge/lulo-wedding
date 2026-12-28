import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import type { CampaignSummary } from "./email-composer";

import { EmailComposerDialog, progressText, skippedLines, StopButton } from "./email-composer";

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
  it("says how many went", () => {
    expect(progressText(campaign())).toBe("20 sent");
  });

  it("keeps a party skipped at send time apart from the rest", () => {
    const run = campaign({ sent: 19, skipped: [skippedAmal] });
    expect(progressText(run)).toBe("19 sent · 1 skipped at send time");
    expect(skippedLines(run)).toEqual(["Amal Khalil: Already replied"]);
  });

  it("names the messages that may not have gone", () => {
    expect(progressText(campaign({ sent: 19, uncertain: 1, channel: "whatsapp" }))).toBe(
      "19 sent · 1 may not have gone",
    );
  });

  it("counts only Stop as not sent, and only pending ones as left", () => {
    const stopped = campaign({ status: "cancelled", sent: 4, stopped: 15, skipped: [skippedAmal] });
    expect(progressText(stopped)).toBe("Stopped: 4 sent · 15 not sent · 1 skipped at send time");

    const sending = campaign({ status: "sending", sent: 5, remaining: 14, skipped: [skippedAmal] });
    expect(progressText(sending)).toBe("5 of 20 sent · 1 skipped at send time");
  });

  it("shows messages still on their way after Stop", () => {
    const run = campaign({ status: "cancelled", sent: 17, stopped: 2, remaining: 1 });
    expect(progressText(run)).toBe("Stopped: 17 sent · 2 not sent · 1 may still go out");
  });
});

const [rae, amal, noor] = ["p1", "p2", "p3"] as Id<"parties">[];
const ids = [rae, amal, noor];
const NOW = new Date(2026, 11, 4, 18, 0).getTime();
const TOMORROW_2130 = new Date(2026, 11, 5, 21, 30).getTime();

const named = (partyId: Id<"parties">, displayName: string) => ({ partyId, displayName, surname: "Haddad" });
const byWhatsApp = (partyId: Id<"parties">, displayName: string, numbers = ["+14165550123"]) => ({
  ...named(partyId, displayName),
  numbers,
});
const byEmail = (partyId: Id<"parties">, displayName: string) => ({
  ...named(partyId, displayName),
  email: "rae@example.com",
});
const skip = (partyId: Id<"parties">, displayName: string, reason: string, whatsAppReason?: string) => ({
  ...named(partyId, displayName),
  reason,
  ...(whatsAppReason ? { whatsAppReason } : {}),
});
const plan = (overrides: Record<string, unknown> = {}) => ({
  whatsApp: [],
  email: [],
  leftOut: [],
  skipped: [],
  missing: 0,
  ...overrides,
});

describe("EmailComposerDialog", () => {
  const prepareArgs = vi.fn();
  let prepared: unknown;
  let campaigns: CampaignSummary[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "performance", "requestAnimationFrame", "cancelAnimationFrame"] });
    vi.setSystemTime(NOW);
    prepareArgs.mockReset();
    prepared = plan({
      whatsApp: [byWhatsApp(rae, "Rae & Cherif", ["+14165550123", "+16475550124"])],
      email: [byEmail(amal, "Amal")],
      skipped: [skip(noor, "Noor", "noEmail", "noPhone")],
      split: { now: 2, later: 0 },
    });
    campaigns = [];
    mocks.query.mockReset();
    mocks.query.mockImplementation((name: string, args: unknown) => {
      if (name === "prepareSend") {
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
      if (name === "campaigns") return campaigns;
      return undefined;
    });
    mocks.actions = {
      previewEmail: vi.fn().mockResolvedValue({ subject: "You are invited", html: "<p>Hello</p>" }),
      whatsAppAccount: vi.fn().mockResolvedValue({ limit: 250, quality: "green" }),
      sendTestWhatsApp: vi.fn().mockResolvedValue({ ok: true }),
      startWhatsAppCampaign: vi.fn().mockResolvedValue({ campaignId: "wa1" }),
    };
    mocks.mutations = {
      startCampaign: vi.fn().mockResolvedValue({ campaignId: "em1" }),
      sendTestEmail: vi.fn(),
      cancelCampaign: vi.fn().mockResolvedValue({ stopped: 1, inFlight: 0 }),
    };
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function renderComposer(props: Partial<Parameters<typeof EmailComposerDialog>[0]> = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const dialog = () => (
      <QueryClientProvider client={client}>
        <EmailComposerDialog
          partyIds={ids}
          open
          onOpenChange={vi.fn()}
          sender={{ name: "Sam Taylor", email: "sam@example.com" }}
          {...props}
        />
      </QueryClientProvider>
    );
    const { rerender, unmount } = render(dialog());
    return { refresh: () => rerender(dialog()), unmount };
  }

  const summary = () => screen.getByRole("region", { name: "What will happen" });
  const sendButton = () => screen.getByRole("button", { name: /^Hold to send \d+ (invitation|reminder)s?$/ });
  const press = (button: HTMLElement) =>
    fireEvent.pointerDown(button, { button: 0, buttons: 1, isPrimary: true, pointerId: 1 });
  const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  function holdToSend() {
    press(sendButton());
    advance(2_020); // Include the first animation frame after the two-second mark.
  }

  it("opens on what will happen: who by WhatsApp, who by email, who is skipped and why", async () => {
    renderComposer();

    expect(screen.getByRole("heading", { name: "Review invitations for 3 parties" })).toBeInTheDocument();
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith({
        kind: "invite",
        partyIds: ids,
        includeAlreadySent: false,
        limit: 250,
      }),
    );
    expect(summary()).toHaveTextContent(
      "1By WhatsAppEach gets their own card with their name on it. 2 numbers in all.",
    );
    expect(summary()).toHaveTextContent("1By emailNo WhatsApp number, so we use their email.");
    expect(summary()).toHaveTextContent(
      "1Skipped: no phone or emailNoor Haddad. Add a contact on their row, then send.",
    );
    expect(sendButton()).toHaveAccessibleName("Hold to send 3 invitations");
    expect(sendButton()).toBeEnabled();
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
    expect(sendButton()).toHaveAccessibleDescription(
      "Hold for 2 seconds. Release early to cancel. With a screen reader, activate to open a confirmation dialog. Sent by Sam.",
    );
  });

  it("holds the plan back until the WhatsApp account has answered", async () => {
    let answer: (value: { limit: number; quality: "green" }) => void = () => {};
    mocks.actions.whatsAppAccount.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderComposer();

    expect(prepareArgs).not.toHaveBeenCalled();
    answer({ limit: 1000, quality: "green" });
    await waitFor(() => expect(prepareArgs).toHaveBeenLastCalledWith(expect.objectContaining({ limit: 1000 })));
  });

  it("asks for email only when told to try email instead, without waiting on WhatsApp", () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif")] });
    renderComposer({ partyIds: [rae], emailOnly: true });

    expect(mocks.actions.whatsAppAccount).not.toHaveBeenCalled();
    expect(prepareArgs).toHaveBeenLastCalledWith({
      kind: "invite",
      partyIds: [rae],
      includeAlreadySent: false,
      emailOnly: true,
    });
    expect(screen.getByRole("heading", { name: "Review invitation for 1 party" })).toBeInTheDocument();
    expect(screen.getByText("By email, as you asked.")).toBeInTheDocument();
  });

  it("says when the rest go on a later day, and the number's quality", async () => {
    prepared = plan({
      whatsApp: [byWhatsApp(rae, "Rae & Cherif"), byWhatsApp(amal, "Amal", ["+16475550124"])],
      split: { now: 1, later: 1, firstLaterAt: TOMORROW_2130 },
    });
    renderComposer();

    expect(await screen.findByText(/1 goes now\. 1 goes tomorrow from 21:30\./)).toBeInTheDocument();
    fireEvent.click(screen.getByText("By WhatsApp"));
    expect(await screen.findByText(/Number quality:/)).toHaveTextContent(
      "Number quality: Green · up to 250 people a day",
    );
    expect(screen.getByText("+1 647 555 0124")).toBeInTheDocument();
  });

  it("offers to remind again the parties reminded in the last 7 days", async () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif")], skipped: [skip(amal, "Amal", "remindedRecently")] });
    renderComposer({ initialKind: "reminder" });

    expect(screen.getByRole("heading", { name: "Review reminders for 3 parties" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "What will happen" })).toHaveTextContent(
      "Skipped: reminded in the last 7 days",
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Also remind the 1 party reminded in the last 7 days" }));
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "reminder", includeAlreadySent: true }),
      ),
    );
    expect(screen.queryByRole("checkbox", { name: /Send again/ })).not.toBeInTheDocument();
  });

  it("offers to send the invitation again to those who already have it, and clears that when the kind changes", async () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif")], skipped: [skip(amal, "Amal", "alreadySent")] });
    renderComposer();

    fireEvent.click(await screen.findByRole("checkbox", { name: "Send again to the one who already has it" }));
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(expect.objectContaining({ includeAlreadySent: true })),
    );
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Message" })).getByRole("radio", { name: "Reminder" }),
    );
    await waitFor(() =>
      expect(prepareArgs).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "reminder", includeAlreadySent: false }),
      ),
    );
  });

  it("on a refusal turns Send off and shows why", async () => {
    const refusal = "That is 502 numbers, and one run sends to 500 at most. Choose fewer parties.";
    prepared = plan({ whatsApp: [byWhatsApp(rae, "Rae & Cherif")], email: [byEmail(amal, "Amal")], refusal });
    renderComposer();

    expect(await screen.findByRole("note")).toHaveTextContent(refusal);
    expect(sendButton()).toBeDisabled();
    expect(screen.queryByRole("button", { name: /Open confirmation/ })).not.toBeInTheDocument();
    holdToSend();
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Draw cards" })).not.toBeInTheDocument();
  });

  it("says why reminders go by email, and still sends them", async () => {
    const notice = "Reminders on WhatsApp are not set up yet (Meta has to approve the message), so these go by email.";
    prepared = plan({ email: [byEmail(amal, "Amal")], notice });
    renderComposer({ initialKind: "reminder" });

    expect(await screen.findByRole("note")).toHaveTextContent(notice);
    expect(sendButton()).toBeEnabled();
  });

  it("offers Draw cards while cards are not ready", async () => {
    mocks.mutations.redrawCards = vi.fn().mockResolvedValue(1);
    prepared = plan({
      whatsApp: [byWhatsApp(rae, "Rae & Cherif")],
      refusal: "1 card not ready. Press Draw cards, then try again in a minute. Test sends still work.",
      cardsNotReady: 1,
    });
    renderComposer();

    expect(await screen.findByRole("note")).toHaveTextContent("1 card not ready");
    expect(sendButton()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Draw cards" }));
    await waitFor(() => expect(mocks.mutations.redrawCards).toHaveBeenCalledWith({}));
    expect(await screen.findByRole("button", { name: /Drawing cards…/ })).toBeDisabled();
  });

  it("shows both channels' previews on request, and sends a test on either", async () => {
    renderComposer();
    expect(screen.queryByRole("figure", { name: "WhatsApp message" })).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole("button", { name: "See exactly what they'll get" }));
    expect(screen.getByRole("figure", { name: "WhatsApp message" })).toHaveTextContent("Dear Rae & Cherif,");
    fireEvent.change(screen.getByLabelText("Test number"), { target: { value: "+14165550199" } });
    fireEvent.click(screen.getByRole("button", { name: "Send test" }));
    await waitFor(() =>
      expect(mocks.actions.sendTestWhatsApp).toHaveBeenCalledWith({ partyId: rae, to: "+14165550199", kind: "invite" }),
    );

    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Preview on" })).getByRole("radio", { name: "Email" }),
    );
    expect(await screen.findByTitle("Email preview")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send me a test" })).toBeInTheDocument();
  });

  it("shows the WhatsApp reminder without a card", async () => {
    renderComposer({ initialKind: "reminder" });
    fireEvent.click(await screen.findByRole("button", { name: "See exactly what they'll get" }));
    const bubble = screen.getByRole("figure", { name: "WhatsApp message" });
    expect(bubble).toHaveTextContent("Hi Rae & Cherif, a gentle nudge from Laura & Lucien.");
    expect(bubble).toHaveTextContent("Please reply when you can. Thank you!");
    expect(bubble).not.toHaveTextContent("password");
    expect(within(bubble).queryByRole("img")).not.toBeInTheDocument();
  });

  it("does not say everything went out while WhatsApp is still answering", async () => {
    mocks.mutations.cancelCampaign.mockResolvedValue({ stopped: 0, inFlight: 1 });
    render(<StopButton campaignId={campaign().campaignId} channel="whatsapp" />);
    fireEvent.click(screen.getByRole("button", { name: "Stop sending" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("1 message may still go out."));
  });

  it("ignores clicks and starts every hold from zero, even just after a release", async () => {
    renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    const button = sendButton();
    fireEvent.click(button, { detail: 1 });
    fireEvent.doubleClick(button, { detail: 2 });
    expect(screen.queryByRole("button", { name: "Confirm and send" })).not.toBeInTheDocument();
    press(button);
    advance(1_999);
    fireEvent.pointerUp(button, { pointerId: 1 });
    press(button);
    advance(1_000);
    const fill = button.querySelector<HTMLElement>("[aria-hidden]");
    expect(fill?.style.clipPath).toMatch(/^inset\(0 50[.\d]*% 0 0\)$/);
    fireEvent.pointerLeave(button, { pointerId: 1 });
    expect(fill?.style.clipPath).toBe("");
    advance(2_000);
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  it("cancels when the primary mouse button is released while another stays down", async () => {
    renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    const button = sendButton();
    press(button);
    advance(1_000);
    fireEvent.pointerMove(button, { pointerId: 1, buttons: 3 });
    expect(button.querySelector<HTMLElement>("[aria-hidden]")?.style.clipPath).not.toBe("");
    fireEvent.pointerMove(button, { pointerId: 1, buttons: 2 });
    advance(1_100);
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  it.each(["screen reader", "short click"])(
    "requires a separate confirmation for %s input, with Cancel focused first",
    async (input) => {
      vi.useRealTimers(); // Let the dialog move focus on its own animation frame.
      renderComposer();
      await waitFor(() => expect(sendButton()).toBeEnabled());
      const opener =
        input === "screen reader"
          ? sendButton()
          : screen.getByRole("button", { name: "Can’t hold? Open confirmation" });
      const activate = () => fireEvent.click(opener, { detail: input === "screen reader" ? 0 : 1 });
      activate();
      const dialog = await screen.findByRole("dialog", { name: "Send 3 invitations?" });
      const cancel = within(dialog).getByRole("button", { name: "Cancel" });
      await waitFor(() => expect(cancel).toHaveFocus());
      fireEvent.click(cancel);
      await waitFor(() => expect(opener).toHaveFocus());
      expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
      expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
      activate();
      fireEvent.click(await screen.findByRole("button", { name: "Confirm and send" }));
      await waitFor(() => expect(mocks.mutations.startCampaign).toHaveBeenCalledTimes(1));
      expect(mocks.actions.startWhatsAppCampaign).toHaveBeenCalledTimes(1);
    },
  );

  it("withdraws a click-only confirmation when the recipients change", async () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif")] });
    const { refresh } = renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    fireEvent.click(sendButton(), { detail: 0 });
    const confirm = await screen.findByRole("button", { name: "Confirm and send" });
    prepared = plan({ email: [byEmail(amal, "Amal")] });
    refresh();
    await waitFor(() => expect(confirm).not.toBeInTheDocument());
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  it("cancels on touch moving outside, pointer cancellation, lost focus and closing the dialog", async () => {
    const { unmount } = renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    const button = sendButton();
    fireEvent.pointerDown(button, { pointerType: "touch", isPrimary: true, button: 0 });
    fireEvent.pointerMove(button, { pointerType: "touch", buttons: 1, clientX: -20 });
    advance(2_100);
    press(button);
    fireEvent.pointerCancel(button, { pointerId: 1 });
    advance(2_100);
    press(button);
    fireEvent(window, new Event("blur"));
    advance(2_100);
    press(button);
    fireEvent(document, new Event("visibilitychange"));
    advance(2_100);
    press(button);
    unmount();
    advance(2_100);
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  it("requires a fresh hold when recipients change even if the count stays the same", async () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif")] });
    const { refresh } = renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    press(sendButton());
    advance(1_000);
    prepared = plan({ email: [byEmail(amal, "Amal")] });
    refresh();
    advance(2_100);
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
    holdToSend();
    await waitFor(() =>
      expect(mocks.mutations.startCampaign).toHaveBeenCalledWith(expect.objectContaining({ partyIds: [amal] })),
    );
  });

  it("cancels a hold if the message changes under it", async () => {
    renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    press(sendButton());
    advance(1_000);
    fireEvent.click(
      within(screen.getByRole("radiogroup", { name: "Message" })).getByRole("radio", { name: "Reminder" }),
    );
    advance(2_000);
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
  });

  it.each([" ", "Enter"])("requires an uninterrupted keyboard hold of %j", async (key) => {
    renderComposer({ initialKind: "reminder" });
    await waitFor(() => expect(sendButton()).toBeEnabled());
    const button = sendButton();
    fireEvent.keyDown(button, { key });
    advance(1_000);
    fireEvent.keyUp(button, { key });
    advance(2_000);
    expect(mocks.mutations.startCampaign).not.toHaveBeenCalled();
    fireEvent.keyDown(button, { key });
    advance(1_000);
    fireEvent.keyDown(button, { key, repeat: true });
    advance(1_020);
    fireEvent.keyUp(button, { key });
    await waitFor(() => expect(mocks.mutations.startCampaign).toHaveBeenCalledTimes(1));
    expect(mocks.actions.startWhatsAppCampaign).toHaveBeenCalledTimes(1);
  });

  it("starts one run per channel on one hold, each with its own request id, and follows both", async () => {
    campaigns = [
      campaign({
        campaignId: "wa1" as CampaignSummary["campaignId"],
        channel: "whatsapp",
        status: "sending",
        total: 2,
        sent: 1,
        remaining: 1,
      }),
      campaign({ campaignId: "em1" as CampaignSummary["campaignId"], status: "done", total: 1, sent: 1 }),
    ];
    const onWatchWaiting = vi.fn();
    renderComposer({ onWatchWaiting });
    await waitFor(() => expect(sendButton()).toBeEnabled());
    holdToSend();

    await waitFor(() => expect(mocks.mutations.startCampaign).toHaveBeenCalledTimes(1));
    expect(mocks.actions.startWhatsAppCampaign).toHaveBeenCalledWith({
      kind: "invite",
      includeAlreadySent: false,
      partyIds: [rae],
      clientRequestId: expect.any(String),
    });
    expect(mocks.mutations.startCampaign).toHaveBeenCalledWith({
      kind: "invite",
      includeAlreadySent: false,
      partyIds: [amal],
      clientRequestId: expect.any(String),
    });
    const [wa] = mocks.actions.startWhatsAppCampaign.mock.calls[0];
    const [email] = mocks.mutations.startCampaign.mock.calls[0];
    expect(wa.clientRequestId).not.toBe(email.clientRequestId);

    const progress = await screen.findByRole("region", { name: "Progress" });
    expect(within(progress).getByRole("heading", { name: "Sending 3 invitations" })).toBeInTheDocument();
    expect(progress).toHaveTextContent("2 of 3 out");
    expect(progress).toHaveTextContent("WhatsApp: 1 of 2 sent");
    expect(progress).toHaveTextContent("Email: 1 sent");
    expect(progress).toHaveTextContent("You can close this now.");

    mocks.mutations.cancelCampaign.mockResolvedValueOnce({ stopped: 0, inFlight: 1 });
    fireEvent.click(within(progress).getByRole("button", { name: "Stop sending" }));
    await waitFor(() => expect(mocks.mutations.cancelCampaign).toHaveBeenCalledTimes(2));
    expect(toast.success).toHaveBeenCalledWith("Stopped. 1 will not go out. 1 message may still go out.");
    fireEvent.click(within(progress).getByRole("button", { name: "Watch them in Waiting" }));
    expect(onWatchWaiting).toHaveBeenCalled();
  });

  it("starts only the email run when nobody goes by WhatsApp", async () => {
    prepared = plan({ email: [byEmail(rae, "Rae & Cherif"), byEmail(amal, "Amal")] });
    renderComposer();
    await waitFor(() => expect(sendButton()).toHaveAccessibleName("Hold to send 2 invitations"));
    holdToSend();
    await waitFor(() => expect(mocks.mutations.startCampaign).toHaveBeenCalledTimes(1));
    expect(mocks.actions.startWhatsAppCampaign).not.toHaveBeenCalled();
  });

  it("says so when only one of the two runs started, and follows that one", async () => {
    mocks.actions.startWhatsAppCampaign.mockRejectedValue(new Error("1 card not ready"));
    campaigns = [campaign({ campaignId: "em1" as CampaignSummary["campaignId"], total: 1, sent: 1 })];
    renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    holdToSend();

    const progress = await screen.findByRole("region", { name: "Progress" });
    expect(within(progress).getByRole("heading", { name: "All sent" })).toBeInTheDocument();
    const { toast } = await import("sonner");
    expect(toast.error).toHaveBeenCalledWith("Only part of it started", expect.anything());
  });

  it.each([
    ["spam", "Stopped by itself: Meta held back several messages in a row."],
    ["quality", "Stopped by itself: Meta marked the number's quality low."],
  ] as const)("says why a WhatsApp run stopped by itself (%s)", async (stopReason, why) => {
    prepared = plan({ whatsApp: [byWhatsApp(rae, "Rae & Cherif")] });
    campaigns = [
      campaign({
        campaignId: "wa1" as CampaignSummary["campaignId"],
        channel: "whatsapp",
        status: "cancelled",
        total: 10,
        sent: 4,
        stopped: 6,
        stopReason,
      }),
    ];
    renderComposer();
    await waitFor(() => expect(sendButton()).toBeEnabled());
    holdToSend();

    const progress = await screen.findByRole("region", { name: "Progress" });
    expect(within(progress).getByRole("heading", { name: "Stopped" })).toBeInTheDocument();
    expect(within(progress).getByRole("note")).toHaveTextContent(why);
  });
});
