import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import { getGiftAccount, getGiftLabels } from "@/lib/functions/gifts";

import { Registry } from "./info-sections";

vi.mock("@/lib/functions/gifts", () => ({ getGiftAccount: vi.fn(), getGiftLabels: vi.fn() }));

const account = {
  bank: "Sample Bank",
  currency: "EUR",
  holder: "Sample Recipient",
  iban: "FR49" + "0".repeat(22) + "1",
  bic: "TESTFRPP",
};

let setNear: (...states: boolean[]) => void;

beforeEach(() => {
  vi.mocked(getGiftLabels).mockResolvedValue([
    { id: "example" as Id<"giftAccounts">, bank: account.bank, currency: account.currency },
  ]);

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        setNear = (...states) => this.callback(states.map((isIntersecting) => ({ isIntersecting })));
        setNear(true);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Registry />
    </QueryClientProvider>,
  );
}

it("shows only the welcome when no destination is published", async () => {
  vi.mocked(getGiftLabels).mockResolvedValue([]);
  show();
  expect(screen.getByRole("status")).toHaveTextContent("Loading the registry");
  await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
  expect(getGiftLabels).toHaveBeenCalledOnce();
  expect(screen.getByText(/We can’t wait/)).not.toHaveTextContent(/account/);
  expect(getGiftAccount).not.toHaveBeenCalled();
});

it("shows an offline message and loads the registry on reconnect", async () => {
  onlineManager.setOnline(false);
  show();
  expect(screen.getByRole("status")).toHaveTextContent(/offline/);
  expect(getGiftLabels).not.toHaveBeenCalled();

  act(() => onlineManager.setOnline(true));
  await screen.findByText(account.bank);
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
  expect(getGiftAccount).not.toHaveBeenCalled();
});

it("picks up the first published account and stops refreshing labels away from the registry", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.mocked(getGiftLabels).mockResolvedValueOnce([]);
  show();
  await waitFor(() => expect(getGiftLabels).toHaveBeenCalledOnce());
  expect(screen.queryByText(account.bank)).not.toBeInTheDocument();

  vi.advanceTimersByTime(30_000);
  await screen.findByText(account.bank);
  expect(getGiftAccount).not.toHaveBeenCalled();

  act(() => setNear(false));
  vi.advanceTimersByTime(60_000);
  expect(getGiftLabels).toHaveBeenCalledTimes(2);
});

it("stops fetching open account details away from Gifts and reads them again on return", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.mocked(getGiftAccount).mockResolvedValue(account);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  await screen.findByText(account.holder);

  act(() => setNear(false));
  vi.advanceTimersByTime(60_000);
  expect(getGiftAccount).toHaveBeenCalledOnce();
  expect(screen.queryByText(account.holder)).not.toBeInTheDocument();

  act(() => setNear(true));
  await screen.findByText(account.holder);
  expect(getGiftAccount).toHaveBeenCalledTimes(2);
});

it("uses the last visibility change when a fast scroll batches several crossings", async () => {
  vi.mocked(getGiftAccount).mockResolvedValue(account);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  await screen.findByText(account.holder);

  act(() => setNear(false, true));
  expect(screen.getByText(account.holder)).toBeInTheDocument();
  act(() => setNear(false));
  act(() => setNear(true, false));
  expect(screen.queryByText(account.holder)).not.toBeInTheDocument();
  expect(getGiftAccount).toHaveBeenCalledOnce();
});

it("only requests an expanded account, copies the unspaced IBAN and clears it on collapse", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.mocked(getGiftAccount).mockResolvedValue(account);
  show();
  const bank = await screen.findByText(account.bank);
  expect(getGiftAccount).not.toHaveBeenCalled();
  fireEvent.click(bank);
  expect(await screen.findByText(account.holder)).toBeInTheDocument();
  expect(getGiftAccount).toHaveBeenCalledWith({ data: { id: "example" } });
  fireEvent.click(screen.getByRole("button", { name: "Copy IBAN" }));
  expect(await screen.findByText("Copied")).toBeInTheDocument();
  expect(writeText).toHaveBeenCalledWith(account.iban);
  writeText.mockRejectedValueOnce(new Error("Blocked"));
  fireEvent.click(screen.getByRole("button", { name: "Copy BIC / SWIFT" }));
  expect(await screen.findByText(/copy it manually/)).toBeInTheDocument();
  expect(screen.getByText(account.bic)).not.toHaveClass("bg-amber/20");
  expect(screen.queryByText("Copied")).not.toBeInTheDocument();
  fireEvent.click(bank);
  await waitFor(() => expect(screen.queryByText(account.holder)).not.toBeInTheDocument());
});

it("highlights a tapped field immediately, then confirms only once the bank check and copy succeed", async () => {
  let verify!: (value: typeof account) => void;
  let finish!: () => void;
  const check = new Promise<typeof account>((resolve) => {
    verify = resolve;
  });
  const writeText = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockReturnValueOnce(check);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  const copy = await screen.findByRole("button", { name: "Copy Account holder" });
  fireEvent.click(copy);
  expect(copy).toHaveTextContent("Copying…");
  expect(screen.getByText(account.holder)).toHaveClass("bg-amber/20");
  fireEvent.click(copy);
  expect(getGiftAccount).toHaveBeenCalledTimes(2);
  expect(writeText).not.toHaveBeenCalled();

  await act(async () => verify(account));
  expect(writeText).toHaveBeenCalledWith(account.holder);
  expect(copy).toHaveTextContent("Copying…");
  await act(async () => finish());
  expect(copy).toHaveTextContent("Copied");
});

it("clears a withdrawn account in an open tab and refreshes the bank list", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockResolvedValue(null);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  await screen.findByText(account.holder);
  vi.mocked(getGiftLabels).mockResolvedValue([]);
  vi.advanceTimersByTime(30_000);
  await waitFor(() => expect(screen.queryByText(account.bank)).not.toBeInTheDocument());
  expect(screen.queryByText(account.holder)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Copy IBAN" })).not.toBeInTheDocument();
});

it("checks again before copying and never copies a replaced account", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockResolvedValue(null);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  await screen.findByText(account.holder);
  vi.mocked(getGiftLabels).mockResolvedValue([
    { id: "other" as Id<"giftAccounts">, bank: "New bank", currency: "EUR" },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Copy IBAN" }));
  await screen.findByText("New bank");
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByText(account.holder)).not.toBeInTheDocument();
});

it("starts the clipboard write on tap but withholds its data if the fresh check fails", async () => {
  const receive = vi.fn();
  const write = vi.fn(async ([item]: { text: Promise<Blob> }[]) => receive(await item.text));
  vi.stubGlobal("navigator", { clipboard: { write } });
  vi.stubGlobal(
    "ClipboardItem",
    class {
      text: Promise<Blob>;
      constructor(data: { "text/plain": Promise<Blob> }) {
        this.text = data["text/plain"];
      }
    },
  );
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockRejectedValue(new Error("Offline"));
  show();
  fireEvent.click(await screen.findByText(account.bank));
  await screen.findByText(account.holder);
  fireEvent.click(screen.getByRole("button", { name: "Copy IBAN" }));
  expect(write).toHaveBeenCalledOnce();
  await screen.findByText(/Details unavailable/);
  expect(receive).not.toHaveBeenCalled();
  expect(screen.queryByText(account.holder)).not.toBeInTheDocument();
});

it("cancels a pending copy when the guest closes the account", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  let finish!: (value: typeof account) => void;
  const delayed = new Promise<typeof account>((resolve) => {
    finish = resolve;
  });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockReturnValueOnce(delayed);
  show();
  const bank = await screen.findByRole("button", { name: /Sample Bank/ });
  fireEvent.click(bank);
  fireEvent.click(await screen.findByRole("button", { name: "Copy IBAN" }));
  expect(getGiftAccount).toHaveBeenCalledTimes(2);
  fireEvent.click(bank);
  await act(async () => finish(account));
  expect(writeText).not.toHaveBeenCalled();
});

it("does not overwrite the second IBAN when the first verification finishes last", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const other = { ...account, bank: "Other bank", holder: "Other recipient", iban: "LT00XXXXXXXXXXXXXXXX" };
  vi.mocked(getGiftLabels).mockResolvedValue([
    { id: "example" as Id<"giftAccounts">, bank: account.bank, currency: account.currency },
    { id: "other" as Id<"giftAccounts">, bank: other.bank, currency: other.currency },
  ]);
  let finish!: (value: typeof account) => void;
  const delayed = new Promise<typeof account>((resolve) => {
    finish = resolve;
  });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockReturnValueOnce(delayed).mockResolvedValue(other);

  show();
  const first = await screen.findByRole("button", { name: /Sample Bank/ });
  fireEvent.click(first);
  fireEvent.click(await screen.findByRole("button", { name: "Copy IBAN" }));
  expect(getGiftAccount).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByText(other.bank));
  expect(first).toHaveAttribute("aria-expanded", "false");
  await waitFor(() => expect(screen.queryByText(account.holder)).not.toBeInTheDocument());
  fireEvent.click(await screen.findByRole("button", { name: "Copy IBAN" }));
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(other.iban);
  await act(async () => finish(account));
  expect(writeText).toHaveBeenCalledOnce();
});

it("waits for verification before offering manual copy after an immediate clipboard denial", async () => {
  const write = vi.fn().mockRejectedValue(new Error("Blocked"));
  vi.stubGlobal("navigator", { clipboard: { write } });
  vi.stubGlobal("ClipboardItem", class {});
  let finish!: (value: null) => void;
  const delayed = new Promise<null>((resolve) => {
    finish = resolve;
  });
  vi.mocked(getGiftAccount).mockResolvedValueOnce(account).mockReturnValueOnce(delayed);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  const iban = await screen.findByRole("button", { name: "Copy IBAN" });
  await act(async () => {
    fireEvent.click(iban);
  });
  expect(write).toHaveBeenCalledOnce();
  expect(screen.queryByText(/copy it manually/)).not.toBeInTheDocument();

  vi.mocked(getGiftLabels).mockResolvedValue([]);
  await act(async () => finish(null));
  await waitFor(() => expect(screen.queryByText(account.bank)).not.toBeInTheDocument());
  expect(screen.queryByText(/copy it manually/)).not.toBeInTheDocument();
});

it("shows Copied only for the most recent field", async () => {
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
  vi.mocked(getGiftAccount).mockResolvedValue(account);
  show();
  fireEvent.click(await screen.findByText(account.bank));
  const iban = await screen.findByRole("button", { name: "Copy IBAN" });
  const bic = screen.getByRole("button", { name: "Copy BIC / SWIFT" });
  fireEvent.click(iban);
  await waitFor(() => expect(iban).toHaveTextContent("Copied"));
  fireEvent.click(bic);
  expect(iban).not.toHaveTextContent("Copied");
  await waitFor(() => expect(bic).toHaveTextContent("Copied"));
  expect(screen.getAllByText("Copied")).toHaveLength(1);
});

it("shows both transfer methods for GBP and copies the unformatted details with leading zeros", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.mocked(getGiftLabels).mockResolvedValue(
    ["GBP", "EUR", "USD"].map((currency) => ({
      id: currency as Id<"giftAccounts">,
      bank: account.bank,
      currency,
    })),
  );
  vi.mocked(getGiftAccount).mockResolvedValue({
    ...account,
    currency: "GBP",
    sortCode: "000012",
    accountNumber: "00000001",
  });
  show();
  fireEvent.click(await screen.findByText("GBP"));
  expect(await screen.findByText("UK transfers")).toBeInTheDocument();
  expect(screen.getByText("International transfers")).toBeInTheDocument();
  expect(screen.getByText("00-00-12")).toBeInTheDocument();
  expect(screen.getByText("FR49 0000 0000 0000 0000 0000 001")).toBeInTheDocument();
  expect(screen.getByText(account.bic)).toBeInTheDocument();
  for (const [label, value] of [
    ["Sort code", "000012"],
    ["Account number", "00000001"],
  ]) {
    fireEvent.click(screen.getByRole("button", { name: `Copy ${label}` }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(value));
  }
});
