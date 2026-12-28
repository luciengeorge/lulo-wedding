import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { beforeEach, expect, it, vi } from "vitest";

import { GiftRegistry } from "./gift-registry";

const state = vi.hoisted(() => ({ allowed: true, accounts: [] as unknown[], save: vi.fn() }));
vi.mock("convex/react", () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref) === "admin:giftEditor" ? state.allowed : state.accounts,
  useMutation: () => state.save,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn() } }));

const iban = "LT86" + "0".repeat(15) + "1";
const details = { bank: "Revolut", currency: "EUR", holder: "Sample Account", iban, bic: "TESTLT22" };

beforeEach(() => {
  state.allowed = true;
  state.accounts = [];
  state.save.mockReset();
});

async function click(name: string) {
  fireEvent.click(await screen.findByRole("button", { name }));
}

it("leaves the dashboard unchanged for other admins", () => {
  state.allowed = false;
  render(<GiftRegistry />);
  expect(screen.queryByText("Gift registry")).toBeNull();
});

it("validates the form and requires a separate publish action", async () => {
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Add Revolut");
  await click("Review details");
  expect(await screen.findByText("Check the IBAN against your bank statement")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Account holder/), { target: { value: details.holder } });
  fireEvent.change(screen.getByLabelText("IBAN"), { target: { value: iban.toLowerCase() } });
  fireEvent.change(screen.getByLabelText("BIC / SWIFT"), { target: { value: "test lt 22" } });
  await click("Review details");
  expect(await screen.findByText("Review bank details")).toBeInTheDocument();
  expect(state.save).not.toHaveBeenCalled();
  await click("Back");
  expect(screen.getByLabelText("IBAN")).toHaveValue(iban.toLowerCase());
  await click("Review details");
  await click("Publish account");
  await waitFor(() => expect(state.save).toHaveBeenCalledWith({ previous: null, slot: "revolut", details }));
});

it("keeps the branch code when a spaced BIC is pasted", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut");
  const input = screen.getByLabelText("BIC / SWIFT");
  expect(input).not.toHaveAttribute("maxlength");
  fireEvent.change(input, { target: { value: "T E S T L T 2 2 A B C" } });

  await click("Review details");
  expect(await screen.findByText("TESTLT22ABC")).toBeInTheDocument();
  await click("Publish account");
  expect(state.save).toHaveBeenCalledWith({
    previous: "original",
    slot: "revolut",
    details: { ...details, bic: "TESTLT22ABC" },
  });
});

it("rejects a longer currency code instead of cutting it down to USD", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut");
  const input = screen.getByLabelText("Currency");
  expect(input).not.toHaveAttribute("maxlength");
  fireEvent.change(input, { target: { value: "USDT" } });
  await click("Review details");
  expect(await screen.findByText("Enter a currency code such as EUR")).toBeInTheDocument();
  expect(state.save).not.toHaveBeenCalled();
});

it("asks before removing an account and uses the original version", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut");
  await click("Remove");
  expect(state.save).not.toHaveBeenCalled();
  await click("Confirm removal");
  expect(state.save).toHaveBeenCalledWith({ previous: "original", slot: "revolut", details: null });
});

it("keeps a draft and its original version when another tab replaces or removes the account", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  const { rerender } = render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut");
  fireEvent.change(screen.getByLabelText("Bank name"), { target: { value: "My draft" } });

  state.accounts = [{ id: "replacement", slot: "revolut", details }];
  rerender(<GiftRegistry />);
  expect(screen.getByLabelText("Bank name")).toHaveValue("My draft");
  await click("Review details");
  await screen.findByText("Review bank details");
  state.accounts = [];
  rerender(<GiftRegistry />);
  expect(screen.getByText("My draft")).toBeInTheDocument();

  state.save.mockRejectedValueOnce(new Error("Conflict"));
  await click("Publish account");
  expect(state.save).toHaveBeenCalledWith({
    previous: "original",
    slot: "revolut",
    details: { ...details, bank: "My draft" },
  });
  await click("Back");
  expect(screen.getByLabelText("Bank name")).toHaveValue("My draft");
});
