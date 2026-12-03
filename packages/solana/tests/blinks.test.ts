import { Keypair } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import type { VouchaAuditResult } from "@voucha/core";
import {
  SOLANA_ACTIONS_CORS_HEADERS,
  buildActionsJson,
  buildVouchaBlinkGetResponse,
  buildVouchaBlinkPostResponse,
} from "../src/blinks.js";
import { extractMemoFromSerializedTransaction } from "../src/memo.js";

const MOCK_BLOCKHASH = "11111111111111111111111111111111";

function makeAudit(verdict: VouchaAuditResult["verdict"]): VouchaAuditResult {
  const isVerified = verdict === "VERIFIED_COPYABLE";
  return {
    agent: "voucha-v1",
    wallet_address: "DEhkPX1111111111111111111111111111111116QKJ",
    network: "solana",
    audit_timestamp: "2026-12-03T12:00:00Z",
    launchpads_detected: ["pump-fun"],
    headline_realized_pnl_usd: 100000,
    organic_realized_pnl_usd: isVerified ? 95000 : 4000,
    organic_profit_ratio: isVerified ? 0.95 : 0.04,
    anomalous_volume_ratio: 0,
    median_copy_window_sec: isVerified ? 42 : 3.5,
    required_min_copy_window_sec: 15,
    verdict,
    copy_trade_gate: isVerified ? "ALLOW" : "BLOCK",
    flags: [],
    token_breakdowns: [],
    oldest_sol_funding: null,
    api_calls_made: 6,
    citations: [],
    evidence_merkle_root: `0x${"ab".repeat(32)}`,
    solana_attestation_sig: null,
  };
}

describe("Solana Actions / Blinks", () => {
  it("emits valid actions.json discovery rules and spec CORS headers", () => {
    const manifest = buildActionsJson();
    expect(manifest.rules).toHaveLength(2);
    expect(manifest.rules[0].apiPath).toBe("/api/actions/voucha/*");
    expect(SOLANA_ACTIONS_CORS_HEADERS["X-Action-Version"]).toBe("2.2.1");
    expect(SOLANA_ACTIONS_CORS_HEADERS["Access-Control-Allow-Origin"]).toBe("*");
  });

  it("builds spec-compliant Blink GET cards for both VERIFIED_COPYABLE and STAGED_PNL_REFUSE", () => {
    const stagedCard = buildVouchaBlinkGetResponse({
      audit: makeAudit("STAGED_PNL_REFUSE"),
      baseUrl: "https://voucha.app",
    });
    expect(stagedCard.type).toBe("action");
    expect(stagedCard.title).toContain("STAGED_PNL_REFUSE (BLOCK)");
    expect(stagedCard.description).toContain("$100,000.00");
    expect(stagedCard.description).toContain("$4,000.00");
    expect(stagedCard.links?.actions[0].href).toBe(
      "https://voucha.app/api/actions/voucha/DEhkPX1111111111111111111111111111111116QKJ",
    );

    const verifiedCard = buildVouchaBlinkGetResponse({
      audit: makeAudit("VERIFIED_COPYABLE"),
      baseUrl: "https://voucha.app/",
    });
    expect(verifiedCard.title).toContain("VERIFIED COPYABLE (ALLOW)");
  });

  it("builds a valid unsigned Memo transaction on POST and rejects invalid Solana accounts", () => {
    const caller = Keypair.generate();
    const audit = makeAudit("VERIFIED_COPYABLE");
    const postResp = buildVouchaBlinkPostResponse({
      audit,
      account: caller.publicKey.toBase58(),
      recentBlockhash: MOCK_BLOCKHASH,
    });

    expect(postResp.type).toBe("transaction");
    expect(postResp.message).toContain("VERIFIED_COPYABLE");
    const memo = extractMemoFromSerializedTransaction(postResp.transaction);
    expect(memo).toContain("voucha:v1|");
    expect(memo).toContain(audit.wallet_address);

    expect(() =>
      buildVouchaBlinkPostResponse({
        audit,
        account: "not-a-valid-pubkey",
        recentBlockhash: MOCK_BLOCKHASH,
      }),
    ).toThrow(/Invalid Solana account public key/);
  });
});
