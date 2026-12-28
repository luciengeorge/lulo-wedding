import { z } from "zod";

/**
 * The guest list's `?view=` and `?tab=`. Absent or unknown means the table and
 * Everyone, so an old link still opens.
 */
export const AdminSearchSchema = z.object({
  view: z.enum(["table", "board"]).optional().catch(undefined),
  tab: z.enum(["needInviting", "waiting", "problems", "replied", "all"]).optional().catch(undefined),
});

// Only carry the RSVP alert's tab through sign-in, never a user-supplied return URL.
export const AdminLoginSearchSchema = z.object({
  tab: z.literal("replied").optional().catch(undefined),
});

export type AdminView = NonNullable<z.infer<typeof AdminSearchSchema>["view"]>;
export type AdminTab = NonNullable<z.infer<typeof AdminSearchSchema>["tab"]>;
