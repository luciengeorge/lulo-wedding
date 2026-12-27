import { expect, it } from "vitest";

import { publicVitals } from "./public-vitals";

it("keeps numeric timings without links, identities or DOM context", () => {
  const url = "https://example.test/enter";
  const sample = {
    token: "project",
    distinct_id: "anonymous",
    $current_url: url + "?code=fixture#fragment",
    $web_vitals_LCP_value: 1234,
    $web_vitals_INP_event: { url: "private" },
    $web_vitals_CLS_value: "invalid",
    email: "fixture@example.test",
  };
  expect(publicVitals(sample)).toEqual({
    token: "project",
    distinct_id: "anonymous",
    $process_person_profile: false,
    $current_url: url,
    $pathname: "/enter",
    $web_vitals_LCP_value: 1234,
  });
  expect(publicVitals({ ...sample, $current_url: "https://example.test/private" })).toBeNull();
  expect(publicVitals({ ...sample, $is_identified: true })).toBeNull();
  expect(publicVitals({ $current_url: url })).toBeNull();
});
