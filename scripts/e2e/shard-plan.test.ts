import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
  discoverSpecFiles,
  E2E_PROJECTS,
  extractTimingsFromReport,
  loadTimings,
  matchesProject,
  mergeTimings,
  parseShard,
  planShards,
  timingKey,
} from "./shard-plan";

const E2E_DIR = resolve(process.cwd(), "e2e");
const TIMINGS_PATH = resolve(E2E_DIR, "timings.json");

describe("e2e shard-plan", () => {
  it("parses valid shard specs and rejects invalid ones", () => {
    expect(parseShard("1/8")).toEqual({ index: 1, total: 8 });
    expect(parseShard(" 8/8 ")).toEqual({ index: 8, total: 8 });
    expect(() => parseShard("0/8")).toThrow();
    expect(() => parseShard("9/8")).toThrow();
    expect(() => parseShard("1/0")).toThrow();
    expect(() => parseShard("foo")).toThrow();
  });

  it.each([1, 4, 8, 10])(
    "partitions every (project, spec) with zero drops and zero duplicates for %d shards",
    (total) => {
      const specFiles = discoverSpecFiles(E2E_DIR);
      expect(specFiles.length).toBeGreaterThan(0);
      expect(specFiles.every((file) => !file.startsWith("smoke/"))).toBe(true);

      const expectedKeys = new Set<string>();
      for (const project of E2E_PROJECTS) {
        for (const file of specFiles) {
          if (matchesProject(project, file)) {
            expectedKeys.add(timingKey(project.name, file));
          }
        }
      }

      const timings = loadTimings(TIMINGS_PATH);
      const shards = planShards({ total, specFiles, timings });
      expect(shards).toHaveLength(total);

      const seen = new Set<string>();
      for (const shard of shards) {
        for (const [project, files] of shard.byProject) {
          for (const file of files) {
            const key = timingKey(project, file);
            expect(seen.has(key)).toBe(false);
            seen.add(key);
          }
        }
      }

      expect(seen).toEqual(expectedKeys);
    },
  );

  it("still schedules brand-new specs absent from timings.json", () => {
    const specFiles = [...discoverSpecFiles(E2E_DIR), "guest/brand-new.spec.ts"];
    const shards = planShards({ total: 8, specFiles, timings: loadTimings(TIMINGS_PATH) });

    const assignedProjects = new Set<string>();
    for (const shard of shards) {
      for (const [project, files] of shard.byProject) {
        if (files.includes("guest/brand-new.spec.ts")) {
          assignedProjects.add(project);
        }
      }
    }

    expect(assignedProjects).toEqual(new Set(["guest-desktop", "guest-iphone", "guest-android"]));
  });

  it("balances the real suite tightly across 8 shards", () => {
    const shards = planShards({
      total: 8,
      e2eDir: E2E_DIR,
      timings: loadTimings(TIMINGS_PATH),
    });
    const times = shards.map((s) => s.estimatedMs);
    const spreadMs = Math.max(...times) - Math.min(...times);
    expect(spreadMs).toBeLessThan(15_000);
  });

  it("merges timings with exponential smoothing and prunes removed keys", () => {
    expect(
      mergeTimings(
        {
          "guest-desktop::guest/home.spec.ts": 20_000,
          "admin-desktop::admin/csv.spec.ts": 8_000,
          "guest-desktop::guest/deleted.spec.ts": 15_000,
        },
        { "guest-desktop::guest/home.spec.ts": 30_000, "guest-desktop::guest/new.spec.ts": 12_000 },
        new Set([
          "guest-desktop::guest/home.spec.ts",
          "admin-desktop::admin/csv.spec.ts",
          "guest-desktop::guest/new.spec.ts",
        ]),
      ),
    ).toEqual({
      "admin-desktop::admin/csv.spec.ts": 8_000,
      "guest-desktop::guest/home.spec.ts": 25_000,
      "guest-desktop::guest/new.spec.ts": 12_000,
    });
  });

  it("extracts per-(project, file) durations from a Playwright JSON report and ignores setup", () => {
    const measured = extractTimingsFromReport({
      suites: [
        {
          file: "admin.setup.ts",
          specs: [{ tests: [{ projectName: "setup", results: [{ duration: 5_000 }] }] }],
        },
        {
          file: "guest/home.spec.ts",
          suites: [
            {
              specs: [
                {
                  tests: [
                    { projectName: "guest-desktop", results: [{ duration: 1_200.4 }, { duration: 800.2 }] },
                    { projectName: "guest-iphone", results: [{ duration: 3_100 }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(measured).toEqual({
      "guest-desktop::guest/home.spec.ts": 2_001,
      "guest-iphone::guest/home.spec.ts": 3_100,
    });
  });
});
