// Only scalar readings from the public entry page. Nested SDK events may
// include the original URL, DOM attribution, or navigation details.
export function publicVitals(properties: Record<string, unknown>) {
  const url = properties.$current_url;
  if (typeof url !== "string" || !URL.canParse(url)) return null;
  const { pathname, origin } = new URL(url);
  if (pathname !== "/enter") return null;
  const values = Object.entries(properties).filter(
    ([key, value]) => /^\$web_vitals_(CLS|FCP|INP|LCP|TTFB)_value$/.test(key) && Number.isFinite(value),
  );
  if (!values.length || properties.$is_identified === true) return null;
  // PostHog needs these transport fields after before_send. Keep the existing
  // anonymous visitor or cookieless sentinel without forwarding person updates.
  const transport = Object.entries(properties).filter(([key]) =>
    ["token", "distinct_id", "$cookieless_mode", "app", "source"].includes(key),
  );
  return {
    ...Object.fromEntries(transport),
    $process_person_profile: false,
    $current_url: origin + pathname,
    $pathname: pathname,
    ...Object.fromEntries(values),
  };
}
