# Guest page performance

## Baseline

Production build of `ae8e59f`, the guest session change. Each row has three cold Lighthouse runs. A, BP and SEO are Accessibility, Best Practices and SEO from the first full report.

| Page | Profile | Performance | Median | A | BP | SEO |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Home | Mobile | 99, 98, 98 | 98 | 100 | 92 | 66 |
| Home | Desktop | 100, 100, 100 | 100 | 100 | 92 | 69 |
| Enter | Mobile | 99, 99, 99 | 99 | 100 | 92 | 66 |
| Enter | Desktop | 100, 100, 100 | 100 | 100 | 92 | 66 |
| RSVP | Mobile | 100, 100, 100 | 100 | 100 | 92 | 63 |
| RSVP | Desktop | 100, 100, 100 | 100 | 100 | 92 | 63 |

Home and Enter took 2.12 s and 1.97 s respectively to paint the largest element on mobile (median LCP). Both were olive branches. The third mobile home run flagged 44.7 kB of excess image data and estimated 450 ms of potential savings. The third Enter run flagged 75.5 kB across the pair. RSVP painted its largest element in 0.92 s.

## Reproduce

1. Use Node 24, pnpm 10 and the locked Playwright 1.64.1 Chromium on Linux. Run `pnpm install --frozen-lockfile` and `pnpm exec playwright install chromium`.
2. Run `pnpm e2e:backend` and wait for the local backend and production build. Start `pnpm e2e:serve` in another terminal. Restart both after each change.
3. Run `pnpm exec playwright test -c scripts/perf/playwright.config.ts` from the repo root. This resets the throwaway backend, seeds a fictional three-event invitation and saves its local session. Don't run other suites against it at the same time.
4. Run the following in a fresh terminal at the repo root. Use a Chrome executable supported on your machine for `CHROME_PATH`. The runner and raw reports stay under the ignored `.e2e` directory. Keep reports private as they include page contents.

```sh
npm install --prefix .e2e/perf --no-save lighthouse@13.9.1 puppeteer-core@26.3.0
cp scripts/perf/lh.mjs .e2e/perf/
CHROME_PATH="$(node -p 'require("@playwright/test").chromium.executablePath()')" node .e2e/perf/lh.mjs
```

The runner uses fresh browsers and the [Lighthouse authenticated page recipe](https://github.com/GoogleChrome/lighthouse/blob/main/docs/recipes/auth/README.md). Only Home and RSVP start with fixture cookies. Enter is the name and password form. The runner checks the final URL and HTTP status so a redirect to the gate cannot count as a fast invitation. The recorded browser was Chromium headless shell 156.0.8078.4.

This measures a local production build, with the same gzip proxy throughout. [Vercel compresses text responses](https://vercel.com/docs/how-vercel-cdn-works/compression) and can use Brotli. Local Nitro has no CDN, remote database latency, private album, film keys or Vercel analytics endpoints. The latter return 404 locally. Private pages retain their intentional noindex policy.

## Stack and constraints

- TanStack Start 1.169.3, Router 1.170.45 and React 19.3.1. Keep [automatic route splitting](https://tanstack.com/router/latest/docs/framework/react/guide/automatic-code-splitting). [Deferred hydration](https://tanstack.com/start/latest/docs/framework/react/guide/deferred-hydration) would need extra care for the navigation and forms that have to work immediately.
- Vite 8.3.4 and Nitro 3.0.260903-beta. [Build-time environment constants](https://vite.dev/guide/env-and-mode) can remove unused integrations. Avoid double compression on the host. Versions come from the installed lockfile. The docs describe the current releases, so verify behavior in the built files.
- Keep the initial image in the HTML. Use [responsive sources](https://web.dev/articles/serve-responsive-images) and check [LCP discovery and priority](https://web.dev/articles/optimize-lcp). Leave fonts, transitions and tracking behavior alone.
- The six full-page snapshots passed twice on the unchanged build at 390 × 844 and 1440 × 900. No masks. Keep the 0.001 pixel ratio and the original snapshots. Check name lookup, navigation, schedule, RSVP submission and decline on each build.

## Experiments

1. **Keep responsive olive branches.** Generate 320 px WebP copies from the two 435 px originals at quality 91. Use the existing CSS widths for source selection. Mobile transfers fell by 24,024 bytes on Home and 48,168 bytes on Enter. Median mobile LCP fell from 2.12 to 1.59 s on Home and from 1.97 to 1.52 s on Enter. Home scored 99, 99, 99 and Enter scored 100, 100, 100. All six desktop runs scored 100. The other categories held. All six snapshots and 15 interaction and setup checks passed.
2. **Revert high fetch priority on Home.** The branch request moved from Low to High. Mobile scores were 97, 99, 99 and desktop stayed at 100. Median LCP moved only 65 ms and blocking time was worse, with a concurrent unit run during part of the batch. All six snapshots and 15 interaction and setup checks passed.
3. **Keep a 240 px source for Home.** The third mobile report still showed that 320 px was large for a 231 px slot. The 240 px WebP at quality 86 saves another 11,622 bytes. Mobile LCP fell from 1.59 to 1.36 s. Scores were 99, 100, 100 on mobile and 100, 100, 100 on desktop. The other categories held. All six snapshots and 15 interaction and setup checks passed.

4. **Recheck after merging the session fixes from #64.** Home scored 99, 100, 99 on mobile. Its median LCP was still 1.36 s, but median total blocking time was 102 ms. The third report found 97 kB unused in the auth client chunk. Enter and RSVP held at 100 on mobile. All three pages stayed at 100 on desktop.
5. **Keep the auth client out of the guest bundle.** The home page only needs it to sign an admin out. Import it in that handler and skip the PostHog provider import in builds without a key. In the initial build without a key, successful mobile Home script transfers fell from 342,723 to 225,793 bytes and median blocking time fell from 102 to 27 ms. With a test key and a local collector, the SDK requested its configuration before input and the form hydrated without a session request. The SDK filters WebDriver traffic, so this check does not confirm pageview delivery.

6. **Separate session sync from analytics.** With a key, the original dynamic import still fetched Better Auth and made the forms wait for a second download. Vite now selects the provider at build time. The account and admin layouts own session sync. On all three pages, in both builds, the browser loaded no Better Auth code and made zero session requests. The analytics build requested configuration on each page.

## Public PageSpeed check

Google PageSpeed Insights measured the live public homepage before this PR. It lands on the sign-in form. Mobile and desktop both scored 100 for Performance, 100 for Accessibility, 96 for Best Practices and 66 for SEO. LCP was 1.6 s on mobile and 0.3 s on desktop. The API returned a quota error, so these numbers come from Google's web interface. No cookies or private links were sent. This is a separate measurement from the signed-in fixture and reflects the live CDN and Vercel scripts.

## Optional PostHog build

A second production build used a test key and a local collector. The SDK loaded with the entry script. The local content security policy blocked an auxiliary script on the mock origin, so this measures the test integration only. The first mobile Home run transferred 330,736 bytes of scripts, including the SDK. No live events were sent.

| Page | Mobile runs | Mobile median | Desktop runs | Desktop median |
| --- | --- | ---: | --- | ---: |
| Home | 98, 97, 98 | 98 | 100, 100, 100 | 100 |
| Enter | 99, 99, 99 | 99 | 100, 100, 100 | 100 |
| RSVP | 99, 99, 98 | 99 | 100, 100, 100 | 100 |

Accessibility, Best Practices and SEO held across both builds. The extra SDK work raised median mobile blocking time to 154 ms on Home. Analytics still starts at page load when configured.

## Final results

The standard build has no PostHog key. Each row uses three cold runs after the review fix.

| Page | Profile | Final runs | Median before → after | Median LCP | A | BP | SEO |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Home | Mobile | 100, 100, 100 | 98 → 100 | 1366 ms | 100 | 92 | 66 |
| Home | Desktop | 100, 100, 100 | 100 → 100 | 333 ms | 100 | 92 | 69 |
| Enter | Mobile | 100, 100, 100 | 99 → 100 | 1661 ms | 100 | 92 | 66 |
| Enter | Desktop | 100, 100, 100 | 100 → 100 | 354 ms | 100 | 92 | 66 |
| RSVP | Mobile | 100, 100, 100 | 100 → 100 | 914 ms | 100 | 92 | 63 |
| RSVP | Desktop | 100, 100, 100 | 100 → 100 | 254 ms | 100 | 92 | 63 |

All six medians reached 100. All six original snapshots passed without masks. The 22 browser checks, including setup, covered guest entry, sticky navigation, schedule details, RSVP submission and decline, admin preview and sign-out, including sign-out from the invitation. The local fixture omits the private album and film. Their component tests passed in the 1,039-test unit suite.
