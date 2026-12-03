import { describe, expect, it } from "vitest";
import { canonicalJson, computeEvidenceMerkleRoot } from "../src/merkle.js";

describe("Evidence Merkle Root", () => {
  it("canonicalizes object keys deterministically regardless of insertion order", () => {
    const a = { z: 1, a: { d: 4, b: 2 }, arr: [{ y: 1, x: 2 }] };
    const b = { arr: [{ x: 2, y: 1 }], a: { b: 2, d: 4 }, z: 1 };
    expect(canonicalJson(a)).toBe(canonicalJson(b));
  });

  it("produces identical 0x-prefixed 64-hex SHA-256 Merkle root for identical leaves", () => {
    const root1 = computeEvidenceMerkleRoot([{ b: 2, a: 1 }, { token: "WIN", pnl: 100 }, "leaf3"]);
    const root2 = computeEvidenceMerkleRoot([{ a: 1, b: 2 }, { pnl: 100, token: "WIN" }, "leaf3"]);
    expect(root1).toMatch(/^0x[a-f0-9]{64}$/);
    expect(root1).toBe(root2);

    const different = computeEvidenceMerkleRoot([{ a: 1, b: 3 }, { pnl: 100, token: "WIN" }, "leaf3"]);
    expect(different).not.toBe(root1);
  });
});
