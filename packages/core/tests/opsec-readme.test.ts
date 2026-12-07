import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Temporary pre-submission OpSec guard.
 * Prevents hackathon/provider strategy keywords from leaking into public README files
 * before the final submission README is published on Dec 14, 2026.
 */
const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "coingecko", regex: /coin\s*gecko/i },
  { label: "long tail / longtail", regex: /long\s*-?\s*tail/i },
  { label: "superteam", regex: /super\s*team/i },
  { label: "hackathon", regex: /hackathon/i },
  { label: "medalist", regex: /medalist/i },
  { label: "blueprint", regex: /blueprint/i },
  { label: "bounty", regex: /\bbounty\b/i },
  { label: "prize pool", regex: /prize\s+pool/i },
];

function findReadmeFiles(rootDir: string): string[] {
  const results: string[] = [];
  const skipDirs = new Set(["node_modules", ".git", ".next", "dist", "out", "target"]);

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && entry.name.toLowerCase() === "readme.md") {
        results.push(fullPath);
      }
    }
  }

  walk(rootDir);
  return results;
}

describe("OpSec README keyword guard", () => {
  const repoRoot = path.resolve(process.cwd(), "../..");
  const readmes = findReadmeFiles(repoRoot);

  it("finds at least the root README.md", () => {
    expect(readmes.length).toBeGreaterThan(0);
  });

  it("contains no forbidden stealth keywords in any README.md", () => {
    const violations: string[] = [];

    for (const file of readmes) {
      const content = fs.readFileSync(file, "utf8");
      const rel = path.relative(repoRoot, file);
      for (const { label, regex } of FORBIDDEN_PATTERNS) {
        if (regex.test(content)) {
          violations.push(`${rel} matched forbidden keyword "${label}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
