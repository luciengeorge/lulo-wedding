import type { ReactNode } from "react";

import { PostHogProvider as BasePostHogProvider } from "@posthog/react";
import posthog from "posthog-js";

import { maskAnalyticsPath, maskAnalyticsUrl } from "@/lib/analytics-path";

import { publicVitals } from "./public-vitals";

const posthogKey = import.meta.env.VITE_POSTHOG_KEY;
const posthogHost = import.meta.env.VITE_POSTHOG_HOST;
const appName = import.meta.env.VITE_APP_NAME ?? "starter-template";
const isProduction = import.meta.env.PROD;

if (typeof window !== "undefined" && isProduction && posthogKey) {
  posthog.init(posthogKey, {
    api_host: posthogHost || "https://eu.i.posthog.com",
    autocapture: false,
    capture_performance: { web_vitals: true },
    before_send: (event) => {
      if (event?.event !== "$web_vitals") return event;
      const properties = publicVitals(event.properties);
      return properties ? { ...event, properties, $set: undefined, $set_once: undefined } : null;
    },
    capture_pageleave: true,
    capture_pageview: true,
    // /rsvp/<token> is the guest's only credential, so it never leaves the
    // device in an event. See src/lib/analytics-path.ts.
    sanitize_properties: (properties) => ({
      ...properties,
      ...(typeof properties.$current_url === "string"
        ? { $current_url: maskAnalyticsUrl(properties.$current_url) }
        : {}),
      ...(typeof properties.$pathname === "string" ? { $pathname: maskAnalyticsPath(properties.$pathname) } : {}),
      ...(typeof properties.$referrer === "string" ? { $referrer: maskAnalyticsUrl(properties.$referrer) } : {}),
    }),
    defaults: "2026-01-30",
    person_profiles: "identified_only",
  });

  posthog.register({
    app: appName,
    source: "web",
  });
}

interface PostHogProviderProps {
  children: ReactNode;
}

export default function PostHogProvider({ children }: PostHogProviderProps) {
  if (!isProduction || !posthogKey) {
    return <>{children}</>;
  }

  return <BasePostHogProvider client={posthog}>{children}</BasePostHogProvider>;
}
