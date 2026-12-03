import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { evaluateDualGate, type WalletForensicData } from "@voucha/core";
import {
  createVouchaMcpServer,
  encodeVouchaMemoReceipt,
  formatGroundedForensicReport,
  verifyAuditEvidence,
} from "../src/index.js";

const SOL_MINT = "So11111111111111111111111111111111111111112";

function buildStagedWalletData(): WalletForensicData {
  return {
    walletAddress: "DEhkPX1111111111111111111111111111111116QKJ",
    network: "solana",
    fetchedAtIso: "2026-12-03T12:00:00Z",
    totalValueUsd: 25000,
    totalRealizedPnlUsd: 100000,
    totalUnrealizedPnlUsd: 0,
    balances: [],
    tokenPnl: [
      {
        network: "solana",
        tokenAddress: "MintStaged111",
        name: "StagedCoin",
        symbol: "STGD",
        decimals: 6,
        realizedPnlUsd: 100000,
        unrealizedPnlUsd: null,
        averageBuyPriceUsd: 0.1,
        averageSellPriceUsd: 1.0,
        totalBuyCount: 1,
        totalSellCount: 5,
        totalBuyTokenAmount: 5000,
        totalSellTokenAmount: 100000,
        totalBuyUsd: 500,
        totalSellUsd: 100000,
      },
    ],
    transfers: {
      items: [
        {
          id: "xf1",
          blockNumber: 300000,
          blockTimestampMs: 1_764_700_000_000,
          blockTimestampIso: "2026-12-02T12:00:00Z",
          txHash: "sig_xf1",
          direction: "in",
          tokenAddress: "MintStaged111",
          amount: 95000,
          amountRaw: "95000000000",
          decimals: 6,
          fromAddress: "DevWallet5BHdu",
          toAddress: "DEhkPX1111111111111111111111111111111116QKJ",
          counterpartyAddress: "DevWallet5BHdu",
          name: "StagedCoin",
          symbol: "STGD",
        },
      ],
      pagesFetched: 1,
      truncated: false,
      nextCursor: null,
    },
    trades: {
      items: [
        {
          id: "b1",
          poolAddress: "Pool1",
          poolDex: "pump-fun",
          blockNumber: 300010,
          blockTimestampMs: 1_764_700_010_000,
          blockTimestampIso: "2026-12-02T12:00:10Z",
          txHash: "sig_b1",
          txFromAddress: "DEhkPX1111111111111111111111111111111116QKJ",
          kind: "buy",
          fromTokenAddress: SOL_MINT,
          toTokenAddress: "MintStaged111",
          fromTokenAmount: 2.5,
          toTokenAmount: 5000,
          priceFromUsd: 200,
          priceToUsd: 0.1,
          volumeUsd: 500,
          isAnomalous: false,
        },
        {
          id: "s1",
          poolAddress: "Pool1",
          poolDex: "pump-fun",
          blockNumber: 300025,
          blockTimestampMs: 1_764_700_014_200,
          blockTimestampIso: "2026-12-02T12:00:14Z",
          txHash: "sig_s1",
          txFromAddress: "DEhkPX1111111111111111111111111111111116QKJ",
          kind: "sell",
          fromTokenAddress: "MintStaged111",
          toTokenAddress: SOL_MINT,
          fromTokenAmount: 100000,
          toTokenAmount: 500,
          priceFromUsd: 1.0,
          priceToUsd: 200,
          volumeUsd: 100000,
          isAnomalous: false,
        },
      ],
      pagesFetched: 1,
      truncated: false,
      nextCursor: null,
    },
    tokenInfoByMint: {
      MintStaged111: {
        tokenAddress: "MintStaged111",
        name: "StagedCoin",
        symbol: "STGD",
        developerAddress: "DevWallet5BHdu",
        developerHoldingPercentage: 15,
        launchpadDetails: null,
        gtVerified: false,
        isNsfw: false,
      },
    },
    launchpadsDetected: ["pump-fun"],
    apiCallsMade: 5,
    citations: [
      {
        endpoint: "/onchain/wallets/DEhkPX/pnl?networks=solana",
        fetchedAtIso: "2026-12-03T12:00:00Z",
        sha256: "b".repeat(64),
        cached: false,
      },
    ],
  };
}

describe("@voucha/mcp", () => {
  it("formats a strictly grounded forensic report citing exact metrics and payload hashes", () => {
    const audit = evaluateDualGate(buildStagedWalletData(), {
      auditTimestampIso: "2026-12-03T12:00:00Z",
    });
    const report = formatGroundedForensicReport(audit);

    expect(report).toContain("STAGED_PNL_REFUSE");
    expect(report).toContain("$100,000.00");
    expect(report).toContain("$5,000.00");
    expect(report).toContain("5.00%");
    expect(report).toContain("DEV_HANDOFF");
    expect(report).toContain("UNCOPYABLE_SNIPER");
    expect(report).toContain(audit.evidence_merkle_root);
    expect(report).toContain("bbbbbbbbbbbbbbbb...");
  });

  it("verifies untampered audit Merkle root + Memo receipt and rejects tampered payloads", () => {
    const audit = evaluateDualGate(buildStagedWalletData(), {
      auditTimestampIso: "2026-12-03T12:00:00Z",
    });
    const { memoText } = encodeVouchaMemoReceipt(audit);

    const validCheck = verifyAuditEvidence(audit, memoText);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.merkleRootMatches).toBe(true);
    expect(validCheck.memoMatches).toBe(true);

    // Tamper with verdict -> both Merkle root and Memo receipt must fail
    const tampered = { ...audit, verdict: "VERIFIED_COPYABLE" as const };
    const invalidCheck = verifyAuditEvidence(tampered, memoText);
    expect(invalidCheck.valid).toBe(false);
    expect(invalidCheck.merkleRootMatches).toBe(false);
    expect(invalidCheck.memoMatches).toBe(false);
  });

  it("serves all 3 tools cleanly over real MCP Client/Server InMemoryTransport", async () => {
    const stagedAudit = evaluateDualGate(buildStagedWalletData(), {
      auditTimestampIso: "2026-12-03T12:00:00Z",
    });

    const server = createVouchaMcpServer({
      auditor: async () => stagedAudit,
    });
    const client = new Client({ name: "voucha-test-client", version: "0.1.0" });

    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    try {
      const tools = await client.listTools();
      const toolNames = tools.tools.map((t) => t.name).sort();
      expect(toolNames).toEqual([
        "voucha_audit_wallet",
        "voucha_check_copy_gate",
        "voucha_verify_attestation",
      ]);

      // 1. Call voucha_audit_wallet
      const auditResp = await client.callTool({
        name: "voucha_audit_wallet",
        arguments: { wallet_address: stagedAudit.wallet_address },
      });
      const auditContent = auditResp.content as Array<{ type: string; text: string }>;
      expect(auditContent).toHaveLength(2);
      expect(auditContent[0].text).toContain("STAGED_PNL_REFUSE");
      const parsedPayload = JSON.parse(auditContent[1].text) as {
        audit: typeof stagedAudit;
        memo_receipt: string;
      };
      expect(parsedPayload.audit.verdict).toBe("STAGED_PNL_REFUSE");
      expect(parsedPayload.memo_receipt).toContain("voucha:v1|");

      // 2. Call voucha_check_copy_gate
      const gateResp = await client.callTool({
        name: "voucha_check_copy_gate",
        arguments: { wallet_address: stagedAudit.wallet_address },
      });
      const gateJson = JSON.parse(
        (gateResp.content as Array<{ type: string; text: string }>)[0].text,
      ) as { allow: boolean; copy_trade_gate: string; verdict: string };
      expect(gateJson.allow).toBe(false);
      expect(gateJson.copy_trade_gate).toBe("BLOCK");
      expect(gateJson.verdict).toBe("STAGED_PNL_REFUSE");

      // 3. Call voucha_verify_attestation
      const verifyResp = await client.callTool({
        name: "voucha_verify_attestation",
        arguments: {
          audit_json: JSON.stringify(parsedPayload.audit),
          memo_text: parsedPayload.memo_receipt,
        },
      });
      const verifyJson = JSON.parse(
        (verifyResp.content as Array<{ type: string; text: string }>)[0].text,
      ) as { valid: boolean; merkleRootMatches: boolean; memoMatches: boolean };
      expect(verifyJson.valid).toBe(true);
      expect(verifyJson.merkleRootMatches).toBe(true);
      expect(verifyJson.memoMatches).toBe(true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
