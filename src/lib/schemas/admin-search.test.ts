import { describe, expect, it } from "vitest";

import { AdminLoginSearchSchema, AdminSearchSchema } from "./admin-search";

describe("AdminSearchSchema", () => {
  it("keeps table or board, and falls back to the table for anything else", () => {
    expect(AdminSearchSchema.parse({ view: "board" })).toEqual({ view: "board" });
    expect(AdminSearchSchema.parse({ view: "table" })).toEqual({ view: "table" });
    expect(AdminSearchSchema.parse({ view: "kanban" }).view).toBeUndefined();
    expect(AdminSearchSchema.parse({}).view).toBeUndefined();
  });

  it("keeps a known tab, and falls back to Everyone for anything else", () => {
    expect(AdminSearchSchema.parse({ tab: "waiting" })).toEqual({ tab: "waiting" });
    expect(AdminSearchSchema.parse({ tab: "needInviting", view: "board" })).toEqual({
      tab: "needInviting",
      view: "board",
    });
    expect(AdminSearchSchema.parse({ tab: "seenNotReplied" }).tab).toBeUndefined();
    expect(AdminSearchSchema.parse({}).tab).toBeUndefined();
  });

  it("still opens a link from before the tabs", () => {
    expect(AdminSearchSchema.parse({ view: "board", lastSeen: "seen" })).toEqual({ view: "board" });
  });
});

it("keeps only the Replied tab through admin sign-in", () => {
  expect(AdminLoginSearchSchema.parse({ tab: "replied", view: "board", redirect: "/other" })).toEqual({
    tab: "replied",
  });
  expect(AdminLoginSearchSchema.parse({ tab: "waiting" }).tab).toBeUndefined();
  expect(AdminLoginSearchSchema.parse({}).tab).toBeUndefined();
});
