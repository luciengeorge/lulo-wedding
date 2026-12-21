import lighthouse from "lighthouse";
import desktop from "lighthouse/core/config/desktop-config.js";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { createGzip } from "node:zlib";
import puppeteer from "puppeteer-core";

const reports = ".e2e/lighthouse";
mkdirSync(reports, { recursive: true });
const { cookies } = JSON.parse(readFileSync(".e2e/perf-guest.json", "utf8"));

// Nitro serves uncompressed files locally. Use the same gzip transport for every run.
const proxy = createServer((req, res) => {
  const upstream = request(
    { hostname: "127.0.0.1", port: 3100, method: req.method, path: req.url, headers: req.headers },
    (response) => {
      const headers = response.headers;
      const gzip =
        req.headers["accept-encoding"]?.includes("gzip") &&
        /text\/|javascript|svg|json/.test(headers["content-type"] ?? "") &&
        !headers["content-encoding"] &&
        response.statusCode === 200;
      if (gzip) {
        delete headers["content-length"];
        headers["content-encoding"] = "gzip";
        headers.vary = "Accept-Encoding";
      }
      res.writeHead(response.statusCode, headers);
      (gzip ? response.pipe(createGzip()) : response).pipe(res);
    },
  );
  upstream.on("error", () => res.writeHead(502).end());
  req.pipe(upstream);
});
proxy.listen(3101, "127.0.0.1");

async function measure(url, mode, run) {
  const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_PATH,
    headless: "shell",
    args: process.argv.slice(2),
  });
  try {
    const page = await browser.newPage();
    if (!url.endsWith("/enter")) {
      await browser.setCookie(
        ...cookies.map(({ name, value, domain, path, httpOnly, secure, sameSite }) => ({
          name,
          value,
          domain,
          path,
          httpOnly,
          secure,
          sameSite,
        })),
      );
    }
    const { lhr } = await lighthouse(
      url,
      {
        disableStorageReset: true,
        logLevel: "error",
        ...(run === 1 ? {} : { onlyCategories: ["performance"] }),
      },
      mode === "desktop" ? desktop : undefined,
      page,
    );
    const document = lhr.audits["network-requests"].details.items.find((item) => item.resourceType === "Document");
    if (
      lhr.finalDisplayedUrl !== url ||
      lhr.runtimeError ||
      document?.statusCode !== 200 ||
      lhr.categories.performance.score == null
    ) {
      throw new Error("Check the fixture and the local production server.");
    }
    return lhr;
  } finally {
    await browser.close();
  }
}

try {
  for (const [name, path] of Object.entries({ home: "/", enter: "/enter", rsvp: "/rsvp/e2e-perf" })) {
    for (const mode of ["mobile", "desktop"]) {
      const scores = [];
      for (let i = 1; i <= 3; i++) {
        const report = await measure(`http://127.0.0.1:3101${path}`, mode, i);
        writeFileSync(`${reports}/${name}-${mode}-${i}.json`, JSON.stringify(report));
        scores.push(Math.round(report.categories.performance.score * 100));
        if (mode === "mobile" && i === 3) {
          const savings = (audit) =>
            (audit.metricSavings.LCP ?? 0) + (audit.metricSavings.FCP ?? 0) + (audit.metricSavings.TBT ?? 0);
          const audits = Object.values(report.audits).filter(
            (audit) => audit.score != null && audit.score < 1 && audit.metricSavings,
          );
          for (const audit of audits.sort((a, b) => savings(b) - savings(a))) {
            if (savings(audit)) console.log(name, audit.id, audit.metricSavings);
          }
        }
      }
      console.log(name, mode, scores.join(", "), "median", scores.toSorted((a, b) => a - b)[1]);
    }
  }
} finally {
  proxy.close();
}
