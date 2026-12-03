import { createHash } from "node:crypto";

/**
 * Deterministic canonical JSON stringification (recursively sorted object keys)
 * so SHA-256 Merkle leaves are 100% reproducible across JS runtimes.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  const entries = keys
    .filter((k) => obj[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`);
  return `{${entries.join(",")}}`;
}

export function sha256Buffer(input: string | Buffer): Buffer {
  return createHash("sha256").update(input).digest();
}

/**
 * Computes a deterministic SHA-256 binary Merkle root (`0x` + 64 hex chars)
 * from an ordered list of leaf payloads. Empty leaf sets hash to sha256("").
 */
export function computeEvidenceMerkleRoot(leaves: unknown[]): string {
  if (leaves.length === 0) {
    return `0x${sha256Buffer("").toString("hex")}`;
  }

  let level: Buffer[] = leaves.map((leaf) =>
    sha256Buffer(typeof leaf === "string" ? leaf : canonicalJson(leaf)),
  );

  while (level.length > 1) {
    const nextLevel: Buffer[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left; // duplicate odd leaf per standard Merkle convention
      nextLevel.push(sha256Buffer(Buffer.concat([left, right])));
    }
    level = nextLevel;
  }

  return `0x${level[0].toString("hex")}`;
}
