/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as admin from "../admin.js";
import type * as billing_gating from "../billing/gating.js";
import type * as billing_index from "../billing/index.js";
import type * as billing_polar from "../billing/polar.js";
import type * as billing_queries from "../billing/queries.js";
import type * as billing_stripe from "../billing/stripe.js";
import type * as billing_types from "../billing/types.js";
import type * as billing_userInfo from "../billing/userInfo.js";
import type * as campaigns from "../campaigns.js";
import type * as cards_font from "../cards/font.js";
import type * as cards_render from "../cards/render.js";
import type * as cards_store from "../cards/store.js";
import type * as crons from "../crons.js";
import type * as e2e from "../e2e.js";
import type * as email_captured from "../email/captured.js";
import type * as email_monogram from "../email/monogram.js";
import type * as email_preview from "../email/preview.js";
import type * as email_resend from "../email/resend.js";
import type * as email_send from "../email/send.js";
import type * as email_templates__components from "../email/templates/_components.js";
import type * as email_templates__invitation from "../email/templates/_invitation.js";
import type * as email_templates__layout from "../email/templates/_layout.js";
import type * as email_templates_accountDeleted from "../email/templates/accountDeleted.js";
import type * as email_templates_changeEmail from "../email/templates/changeEmail.js";
import type * as email_templates_deleteAccount from "../email/templates/deleteAccount.js";
import type * as email_templates_invite from "../email/templates/invite.js";
import type * as email_templates_magicLink from "../email/templates/magicLink.js";
import type * as email_templates_reminder from "../email/templates/reminder.js";
import type * as email_templates_resetPassword from "../email/templates/resetPassword.js";
import type * as email_templates_rsvpConfirmation from "../email/templates/rsvpConfirmation.js";
import type * as email_templates_verify from "../email/templates/verify.js";
import type * as email_templates_welcome from "../email/templates/welcome.js";
import type * as email_templates_whatsappAlert from "../email/templates/whatsappAlert.js";
import type * as http from "../http.js";
import type * as lib_adminAuth from "../lib/adminAuth.js";
import type * as lib_plans from "../lib/plans.js";
import type * as lib_secrets from "../lib/secrets.js";
import type * as lib_webhook from "../lib/webhook.js";
import type * as parties from "../parties.js";
import type * as rag from "../rag.js";
import type * as rateLimiter from "../rateLimiter.js";
import type * as rsvp from "../rsvp.js";
import type * as sends from "../sends.js";
import type * as slack from "../slack.js";
import type * as smoke from "../smoke.js";
import type * as storage from "../storage.js";
import type * as sync_dispatcher from "../sync/dispatcher.js";
import type * as sync_registry from "../sync/registry.js";
import type * as sync_run from "../sync/run.js";
import type * as sync_state from "../sync/state.js";
import type * as sync_types from "../sync/types.js";
import type * as users from "../users.js";
import type * as whatsapp_inbox from "../whatsapp/inbox.js";
import type * as whatsapp_send from "../whatsapp/send.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  admin: typeof admin;
  "billing/gating": typeof billing_gating;
  "billing/index": typeof billing_index;
  "billing/polar": typeof billing_polar;
  "billing/queries": typeof billing_queries;
  "billing/stripe": typeof billing_stripe;
  "billing/types": typeof billing_types;
  "billing/userInfo": typeof billing_userInfo;
  campaigns: typeof campaigns;
  "cards/font": typeof cards_font;
  "cards/render": typeof cards_render;
  "cards/store": typeof cards_store;
  crons: typeof crons;
  e2e: typeof e2e;
  "email/captured": typeof email_captured;
  "email/monogram": typeof email_monogram;
  "email/preview": typeof email_preview;
  "email/resend": typeof email_resend;
  "email/send": typeof email_send;
  "email/templates/_components": typeof email_templates__components;
  "email/templates/_invitation": typeof email_templates__invitation;
  "email/templates/_layout": typeof email_templates__layout;
  "email/templates/accountDeleted": typeof email_templates_accountDeleted;
  "email/templates/changeEmail": typeof email_templates_changeEmail;
  "email/templates/deleteAccount": typeof email_templates_deleteAccount;
  "email/templates/invite": typeof email_templates_invite;
  "email/templates/magicLink": typeof email_templates_magicLink;
  "email/templates/reminder": typeof email_templates_reminder;
  "email/templates/resetPassword": typeof email_templates_resetPassword;
  "email/templates/rsvpConfirmation": typeof email_templates_rsvpConfirmation;
  "email/templates/verify": typeof email_templates_verify;
  "email/templates/welcome": typeof email_templates_welcome;
  "email/templates/whatsappAlert": typeof email_templates_whatsappAlert;
  http: typeof http;
  "lib/adminAuth": typeof lib_adminAuth;
  "lib/plans": typeof lib_plans;
  "lib/secrets": typeof lib_secrets;
  "lib/webhook": typeof lib_webhook;
  parties: typeof parties;
  rag: typeof rag;
  rateLimiter: typeof rateLimiter;
  rsvp: typeof rsvp;
  sends: typeof sends;
  slack: typeof slack;
  smoke: typeof smoke;
  storage: typeof storage;
  "sync/dispatcher": typeof sync_dispatcher;
  "sync/registry": typeof sync_registry;
  "sync/run": typeof sync_run;
  "sync/state": typeof sync_state;
  "sync/types": typeof sync_types;
  users: typeof users;
  "whatsapp/inbox": typeof whatsapp_inbox;
  "whatsapp/send": typeof whatsapp_send;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  actionCache: import("@convex-dev/action-cache/_generated/component.js").ComponentApi<"actionCache">;
  betterAuth: import("../betterAuth/_generated/component.js").ComponentApi<"betterAuth">;
  polar: import("@convex-dev/polar/_generated/component.js").ComponentApi<"polar">;
  rag: import("@convex-dev/rag/_generated/component.js").ComponentApi<"rag">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
};
