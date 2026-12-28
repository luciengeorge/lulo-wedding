import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Id } from "@/../convex/_generated/dataModel";

import { getGiftAccount, getGiftLabels } from "@/lib/functions/gifts";

import { Registry } from "./info-sections";

vi.mock("@/lib/functions/gifts", () => ({ getGiftAccount: vi.fn(), getGiftLabels: vi.fn() }));

beforeEach(() => {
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
  const account = {
    bank: "Sample Bank",
    currency: "EUR",
    holder: "Sample Recipient",
    iban: "FR49" + "0".repeat(22) + "1",
    bic: "TESTFRPP",
  };
  vi.mocked(getGiftLabels).mockResolvedValue([
    { id: "example" as Id<"giftAccounts">, bank: account.bank, currency: account.currency },
  ]);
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
