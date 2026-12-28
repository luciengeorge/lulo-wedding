import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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
  const button = await screen.findByRole("button", { name });
  await act(async () => {
    fireEvent.click(button);
  });
}

it("leaves the dashboard unchanged for other admins", () => {
  state.allowed = false;
  render(<GiftRegistry />);
  expect(screen.queryByText("Gift registry")).toBeNull();
});

it("validates the form and requires a separate publish action", async () => {
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Add account");
  fireEvent.change(screen.getByLabelText("Bank name"), { target: { value: details.bank } });
  await click("Review details");
  expect(await screen.findByText("Check the IBAN against your bank statement")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText(/Account holder/), { target: { value: details.holder } });
  fireEvent.change(screen.getByLabelText("IBAN"), { target: { value: iban.toLowerCase() } });
  fireEvent.change(screen.getByLabelText("BIC / SWIFT"), { target: { value: "test lt 22" } });
  await click("Review details");
  expect(await screen.findByText("Review bank details")).toBeInTheDocument();
  expect(state.save).not.toHaveBeenCalled();
  await click("Back");
  expect(screen.getByLabelText("IBAN")).toHaveValue("LT86 0000 0000 0000 0001");
  await click("Review details");
  await click("Publish account");
  await waitFor(() => expect(state.save).toHaveBeenCalledWith({ previous: null, slot: expect.any(String), details }));
});

it("keeps the branch code when a spaced BIC is pasted", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut EUR ending in 0001");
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

async function selectCurrency(code: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Currency" }));
  const option = await screen.findByRole("option", { name: new RegExp(`^${code} `) });
  fireEvent.pointerDown(option);
  fireEvent.pointerUp(option);
  fireEvent.click(option);
}

it("adds a third account, formats the IBAN and reviews both GBP transfer methods", async () => {
  state.accounts = ["revolut", "france"].map((slot) => ({ id: slot, slot, details }));
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Add account");
  expect(screen.queryByLabelText("Sort code")).toBeNull();
  await selectCurrency("GBP");
  fireEvent.change(screen.getByLabelText("Bank name"), { target: { value: details.bank } });
  fireEvent.change(screen.getByLabelText(/Account holder/), { target: { value: details.holder } });
  fireEvent.change(screen.getByLabelText("IBAN"), { target: { value: iban.toLowerCase() } });
  expect(screen.getByLabelText("IBAN")).toHaveValue("LT86 0000 0000 0000 0001");
  fireEvent.change(screen.getByLabelText("BIC / SWIFT"), { target: { value: details.bic } });
  fireEvent.change(screen.getByLabelText("Sort code"), { target: { value: "000012" } });
  await click("Review details");
  expect(await screen.findByText("Enter the 8-digit account number")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Account number"), { target: { value: "0000 0001" } });
  await click("Review details");
  expect(await screen.findByText("00-00-12")).toBeInTheDocument();
  expect(screen.getByText("00000001")).toBeInTheDocument();
  await click("Publish account");
  expect(state.save).toHaveBeenCalledWith({
    previous: null,
    slot: expect.any(String),
    details: { ...details, currency: "GBP", sortCode: "000012", accountNumber: "00000001" },
  });
});

it("clears the UK fields when changing currency", async () => {
  state.accounts = [
    {
      id: "original",
      slot: "uk",
      details: { ...details, currency: "GBP", sortCode: "000012", accountNumber: "00000001" },
    },
  ];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut GBP ending in 0001");
  expect(screen.getByLabelText("Sort code")).toHaveValue("00-00-12");
  await selectCurrency("USD");
  expect(screen.queryByLabelText("Account number")).toBeNull();
  await click("Review details");
  await click("Publish account");
  expect(state.save).toHaveBeenCalledWith({
    previous: "original",
    slot: "uk",
    details: { ...details, currency: "USD" },
  });
});

it("asks before removing an account and uses the original version", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut EUR ending in 0001");
  await click("Remove");
  expect(state.save).not.toHaveBeenCalled();
  await click("Confirm removal");
  expect(state.save).toHaveBeenCalledWith({ previous: "original", slot: "revolut", details: null });
});

it("keeps a draft and its original version when another tab replaces or removes the account", async () => {
  state.accounts = [{ id: "original", slot: "revolut", details }];
  const { rerender } = render(<GiftRegistry />);
  await click("Gift registry");
  await click("Edit Revolut EUR ending in 0001");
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
