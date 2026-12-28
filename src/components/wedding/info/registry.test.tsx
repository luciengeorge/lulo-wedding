import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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

beforeEach(() => {
  vi.mocked(getGiftLabels).mockResolvedValue([
    { id: "example" as Id<"giftAccounts">, bank: account.bank, currency: account.currency },
  ]);

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.callback([{ isIntersecting: true }]);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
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
  await waitFor(() => expect(getGiftLabels).toHaveBeenCalled());
  expect(screen.getByText(/We can’t wait/)).not.toHaveTextContent(/account/);
  expect(getGiftAccount).not.toHaveBeenCalled();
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
  fireEvent.click(bank);
  await waitFor(() => expect(screen.queryByText(account.holder)).not.toBeInTheDocument());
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
