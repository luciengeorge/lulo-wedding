import { httpRouter } from "convex/server";

import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { authComponent, createAuth } from "./betterAuth/auth";
import { polar } from "./billing/polar";
import { resend } from "./email/resend";
import { verifyHmac } from "./lib/webhook";
import { handle as smoke } from "./smoke";

const http = httpRouter();

authComponent.registerRoutes(http, createAuth, { cors: true });

// Polar webhooks (subscription.created/updated/canceled, product.created/updated, etc.)
// Configure the webhook URL in dash.polar.sh → Settings → Webhooks:
//   https://<your-deployment>.convex.site/polar/webhook
polar.registerRoutes(http, { path: "/polar/webhook" });

// Resend delivery events (sent, delivered, opened, clicked, bounced...). Configure in
// the Resend dashboard → Webhooks, with every email.* event enabled:
//   https://<your-deployment>.convex.site/resend-webhook
// and set RESEND_WEBHOOK_SECRET on the deployment to the signing secret it shows.
http.route({
  path: "/resend-webhook",
  method: "POST",
  handler: httpAction((ctx, req) => resend.handleResendEventWebhook(ctx, req)),
});

// WhatsApp (Meta Cloud API) message statuses, guests' messages and number alerts. In the Meta app →
// WhatsApp → Configuration, set the callback URL to
//   https://<your-deployment>.convex.site/whatsapp-webhook
// with WHATSAPP_VERIFY_TOKEN as the verify token, and subscribe to `messages`,
// `phone_number_quality_update` and `account_update`. Posts are signed with the
// app secret, WHATSAPP_APP_SECRET.
http.route({
  path: "/whatsapp-webhook",
  method: "GET",
  handler: httpAction(async (_ctx, req) => {
    const params = new URL(req.url).searchParams;
    const token = process.env.WHATSAPP_VERIFY_TOKEN;
    if (!token || params.get("hub.mode") !== "subscribe" || params.get("hub.verify_token") !== token) {
      return new Response("forbidden", { status: 403 });
    }
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }),
});

http.route({
  path: "/whatsapp-webhook",
  method: "POST",
  handler: httpAction(async (ctx, req) => {
    const secret = process.env.WHATSAPP_APP_SECRET;
    const body = await req.text();
    const signature = req.headers.get("x-hub-signature-256")?.replace(/^sha256=/, "");
    if (!secret || !(await verifyHmac({ payload: body, signature, secret }))) {
      return new Response("invalid signature", { status: 401 });
    }
    await ctx.runMutation(internal.whatsapp.inbox.receive, { body });
    return new Response(null, { status: 200 });
  }),
});

// Preview smoke tests only. Answers 404 unless the deployment opts in with both
// E2E_CAPTURE_EMAILS and SMOKE_SECRET, which production never has: see convex/smoke.ts.
http.route({ path: "/smoke", method: "POST", handler: smoke });

export default http;
