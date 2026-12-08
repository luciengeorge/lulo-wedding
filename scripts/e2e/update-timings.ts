#!/usr/bin/env tsx
/**
 * Refreshes e2e/timings.json from a Playwright JSON report, a directory of blob
 * zips, or a completed GitHub Actions CI run (`--run <id>`, or the latest green
 * CI run on main when called with no arguments).
 *
 * Examples:
 *   pnpm e2e:timings                     # latest green CI run on main via gh
 *   pnpm e2e:timings --run 48104552635   # a specific CI workflow run via gh
 *   pnpm e2e:timings path/to/blobs-dir   # local directory of report-*.zip files
 *   pnpm e2e:timings path/to/report.json # local Playwright JSON reporter file
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  discoverSpecFiles,
  E2E_PROJECTS,
  extractTimingsFromReport,
  loadTimings,
  matchesProject,
  mergeTimings,
  type PlaywrightJsonReport,
  timingKey,
} from "./shard-plan";

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const E2E_DIR = resolve(ROOT_DIR, "e2e");
const TIMINGS_PATH = resolve(E2E_DIR, "timings.json");
const PLAYWRIGHT_BIN = resolve(ROOT_DIR, "node_modules/.bin/playwright");

function mergeBlobDirToReport(blobDir: string, workDir: string): PlaywrightJsonReport {
  const flatDir = join(workDir, "blobs");
  const jsonPath = join(workDir, "merged.json");
  const collect = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) collect(full);
      else if (entry.isFile() && entry.name.endsWith(".zip")) {
        cpSync(full, join(flatDir, entry.name));
      }
    }
  };
  collect(blobDir);
  execFileSync(PLAYWRIGHT_BIN, ["merge-reports", "--reporter", "json", flatDir], {
    cwd: ROOT_DIR,
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: jsonPath },
    stdio: ["ignore", "ignore", "inherit"],
  });
  return JSON.parse(readFileSync(jsonPath, "utf8")) as PlaywrightJsonReport;
}

function latestMainRunId(): string {
  const raw = execFileSync(
    "gh",
    [
      "run",
      "list",
      "--workflow",
      "ci.yml",
      "--branch",
      "main",
      "--status",
      "completed",
      "--limit",
      "10",
      "--json",
      "databaseId,conclusion",
    ],
    { cwd: ROOT_DIR, encoding: "utf8" },
  );
  const runs = JSON.parse(raw) as { databaseId: number; conclusion: string }[];
  const green = runs.find((run) => run.conclusion === "success");
  if (!green) throw new Error("No successful CI run found on main.");
  return String(green.databaseId);
}

function loadReportFromSource(args: string[], workDir: string): PlaywrightJsonReport {
  const runFlagIdx = args.indexOf("--run");
  if (runFlagIdx !== -1 || args.length === 0) {
    const runId = runFlagIdx !== -1 ? args[runFlagIdx + 1] : latestMainRunId();
    if (!runId) throw new Error("Missing run ID after --run.");
    const downloadDir = join(workDir, "downloaded");
    console.log(`[e2e:timings] downloading blob reports from CI run ${runId}`);
    execFileSync("gh", ["run", "download", runId, "-p", "blob-report-*", "-D", downloadDir], {
      cwd: ROOT_DIR,
      stdio: "inherit",
    });
    return mergeBlobDirToReport(downloadDir, workDir);
  }

  const target = resolve(args[0]);
  const stats = statSync(target);
  if (stats.isDirectory()) return mergeBlobDirToReport(target, workDir);
  return JSON.parse(readFileSync(target, "utf8")) as PlaywrightJsonReport;
}

function main() {
  const workDir = mkdtempSync(join(tmpdir(), "e2e-timings-"));
  try {
    const report = loadReportFromSource(process.argv.slice(2), workDir);
    const measured = extractTimingsFromReport(report);
    const activeKeys = new Set<string>();
    for (const file of discoverSpecFiles(E2E_DIR)) {
      for (const project of E2E_PROJECTS) {
        if (matchesProject(project, file)) activeKeys.add(timingKey(project.name, file));
      }
    }
    const existing = loadTimings(TIMINGS_PATH);
    const updated = mergeTimings(existing, measured, activeKeys);
    writeFileSync(TIMINGS_PATH, `${JSON.stringify(updated, null, 2)}\n`);
    console.log(
      `[e2e:timings] updated ${TIMINGS_PATH} (${Object.keys(measured).length} measured, ${Object.keys(updated).length} active)`,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main();
