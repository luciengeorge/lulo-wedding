import { cronJobs } from "convex/server";

import { internal } from "./_generated/api";

const crons = cronJobs();

// Email rows the Resend component failed or cancelled without telling us. See
// `reconcileQueued` in convex/sends.ts.
crons.interval("reconcile-email-sends", { minutes: 5 }, internal.sends.reconcileQueued);

// Invitation cards still missing or drawn from older art. See `drawStaleCards` in convex/cards/store.ts.
crons.interval("draw-stale-cards", { minutes: 30 }, internal.cards.store.drawStaleCards);

export default crons;
