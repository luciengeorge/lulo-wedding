import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";

/** Guests arrive from WhatsApp, so every guest-facing story runs on both phone engines. */
export const GUEST_SPECS = /e2e\/guest\/.*\.spec\.ts$/;
export const ADMIN_SPECS = /e2e\/admin\/.*\.spec\.ts$/;
/** The full form-shape matrix runs on desktop; the phones run a pairwise spread of it. */
export const FULL_MATRIX = /\.full\.spec\.ts$/;
export const PAIRWISE_MATRIX = /\.pairwise\.spec\.ts$/;

export type E2EProjectName = "guest-desktop" | "guest-iphone" | "guest-android" | "admin-desktop" | "admin-iphone";

export type E2EProjectSpec = {
  name: E2EProjectName;
  testMatch: RegExp;
  testIgnore?: RegExp;
};

/**
 * Single source of truth for which spec files belong to each Playwright project.
 * Both `playwright.config.ts` and the duration-balanced sharder read this list,
 * so a project's file matching can never drift between sharded and unsharded runs.
 */
export const E2E_PROJECTS: readonly E2EProjectSpec[] = [
  { name: "guest-desktop", testMatch: GUEST_SPECS, testIgnore: PAIRWISE_MATRIX },
  { name: "guest-iphone", testMatch: GUEST_SPECS, testIgnore: FULL_MATRIX },
  { name: "guest-android", testMatch: GUEST_SPECS, testIgnore: FULL_MATRIX },
  { name: "admin-desktop", testMatch: ADMIN_SPECS },
  { name: "admin-iphone", testMatch: ADMIN_SPECS },
];

/** Fallback weight for a brand-new spec file not yet recorded in e2e/timings.json. */
export const DEFAULT_SPEC_MS = 30_000;

export type ShardSpec = {
  index: number;
  total: number;
};

export type ShardAssignment = {
  index: number;
  total: number;
  estimatedMs: number;
  byProject: Map<E2EProjectName, string[]>;
};

export type TimingMap = Record<string, number>;

export function timingKey(project: E2EProjectName, relativeFile: string): string {
  return `${project}::${relativeFile}`;
}

export function parseShard(raw: string): ShardSpec {
  const match = /^(\d+)\/(\d+)$/.exec(raw.trim());
  if (!match) {
    throw new Error(`Invalid E2E_SHARD "${raw}". Expected "<index>/<total>", e.g. "1/8".`);
  }
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isInteger(index) || !Number.isInteger(total) || total < 1 || index < 1 || index > total) {
    throw new Error(`Invalid E2E_SHARD "${raw}". Index must be between 1 and total.`);
  }
  return { index, total };
}

export function discoverSpecFiles(e2eDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (prefix === "" && entry.name === "smoke") continue;
        walk(join(dir, entry.name), prefix ? posix.join(prefix, entry.name) : entry.name);
      } else if (entry.isFile() && entry.name.endsWith(".spec.ts")) {
        found.push(prefix ? posix.join(prefix, entry.name) : entry.name);
      }
    }
  };
  walk(e2eDir, "");
  return found.sort((a, b) => a.localeCompare(b));
}

export function matchesProject(project: E2EProjectSpec, relativeFile: string): boolean {
  const syntheticPath = `e2e/${relativeFile}`;
  if (!project.testMatch.test(syntheticPath)) return false;
  if (project.testIgnore && project.testIgnore.test(syntheticPath)) return false;
  return true;
}

export function loadTimings(timingsPath: string): TimingMap {
  if (!existsSync(timingsPath)) return {};
  return JSON.parse(readFileSync(timingsPath, "utf8")) as TimingMap;
}

/**
 * Longest-Processing-Time-first (LPT) bin packing of every (project, spec file)
 * pair across `total` shards.
 *
 * Playwright's built-in `--shard=i/N` splits file-by-file by test count, which
 * left our slowest shard ~3 minutes slower than our fastest (WebKit tests and
 * paced email-invite specs take 3-5x longer per test than desktop matrix tests).
 * Packing by recorded duration keeps every shard within a few seconds of each
 * other, and discovering files from disk ensures newly added specs are always
 * assigned even before their timing is recorded.
 */
export function planShards(options: {
  total: number;
  e2eDir?: string;
  specFiles?: readonly string[];
  timings: TimingMap;
}): ShardAssignment[] {
  const { total, timings } = options;
  if (!Number.isInteger(total) || total < 1) {
    throw new Error(`Invalid shard total: ${total}`);
  }
  const specFiles = options.specFiles ?? discoverSpecFiles(options.e2eDir ?? "e2e");

  const units: { project: E2EProjectName; file: string; key: string; ms: number }[] = [];
  for (const project of E2E_PROJECTS) {
    for (const file of specFiles) {
      if (!matchesProject(project, file)) continue;
      const key = timingKey(project.name, file);
      const recorded = timings[key];
      const ms = typeof recorded === "number" && Number.isFinite(recorded) && recorded > 0 ? recorded : DEFAULT_SPEC_MS;
      units.push({ project: project.name, file, key, ms });
    }
  }

  units.sort((a, b) => b.ms - a.ms || a.key.localeCompare(b.key));

  const shards: ShardAssignment[] = Array.from({ length: total }, (_, idx) => ({
    index: idx + 1,
    total,
    estimatedMs: 0,
    byProject: new Map(),
  }));

  for (const unit of units) {
    let lightest = shards[0];
    for (let i = 1; i < shards.length; i++) {
      if (shards[i].estimatedMs < lightest.estimatedMs) {
        lightest = shards[i];
      }
    }
    lightest.estimatedMs += unit.ms;
    const list = lightest.byProject.get(unit.project) ?? [];
    list.push(unit.file);
    lightest.byProject.set(unit.project, list);
  }

  for (const shard of shards) {
    for (const [project, files] of shard.byProject) {
      shard.byProject.set(
        project,
        [...files].sort((a, b) => a.localeCompare(b)),
      );
    }
  }

  return shards;
}

export function planShard(options: {
  index: number;
  total: number;
  e2eDir?: string;
  specFiles?: readonly string[];
  timings: TimingMap;
}): ShardAssignment {
  const shards = planShards(options);
  const shard = shards[options.index - 1];
  if (!shard) {
    throw new Error(`Shard index ${options.index} out of range for total ${options.total}`);
  }
  return shard;
}

export type PlaywrightJsonSuite = {
  file?: string;
  specs?: {
    file?: string;
    tests?: {
      projectName?: string;
      results?: { duration?: number }[];
    }[];
  }[];
  suites?: PlaywrightJsonSuite[];
};

export type PlaywrightJsonReport = {
  suites?: PlaywrightJsonSuite[];
};

const VALID_PROJECTS = new Set<string>(E2E_PROJECTS.map((project) => project.name));

/** Aggregates total duration per (project, spec file) from Playwright's JSON reporter output. */
export function extractTimingsFromReport(report: PlaywrightJsonReport): TimingMap {
  const totals: TimingMap = {};
  const walk = (suite: PlaywrightJsonSuite, inheritedFile: string) => {
    const file = suite.file || inheritedFile;
    for (const spec of suite.specs ?? []) {
      const specFile = (spec.file || file).replace(/\\/g, "/");
      for (const test of spec.tests ?? []) {
        const project = test.projectName;
        if (!project || !VALID_PROJECTS.has(project) || !specFile) continue;
        const duration = (test.results ?? []).reduce((sum, result) => sum + (result.duration ?? 0), 0);
        const key = `${project}::${specFile}`;
        totals[key] = (totals[key] ?? 0) + duration;
      }
    }
    for (const child of suite.suites ?? []) {
      walk(child, file);
    }
  };
  for (const suite of report.suites ?? []) {
    walk(suite, "");
  }
  return Object.fromEntries(
    Object.entries(totals)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, ms]) => [key, Math.round(ms)]),
  );
}

/** Moves existing timings halfway toward newly measured durations to dampen noise. */
export function mergeTimings(existing: TimingMap, measured: TimingMap, activeKeys?: ReadonlySet<string>): TimingMap {
  const keys = [...new Set([...Object.keys(existing), ...Object.keys(measured)])]
    .filter((key) => !activeKeys || activeKeys.has(key))
    .sort((a, b) => a.localeCompare(b));
  const next: TimingMap = {};
  for (const key of keys) {
    const prev = existing[key];
    const curr = measured[key];
    if (typeof curr === "number" && Number.isFinite(curr) && curr > 0) {
      next[key] =
        typeof prev === "number" && Number.isFinite(prev) && prev > 0
          ? Math.round((prev + curr) / 2)
          : Math.round(curr);
    } else if (typeof prev === "number" && Number.isFinite(prev) && prev > 0) {
      next[key] = Math.round(prev);
    }
  }
  return next;
}
