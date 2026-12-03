import { describe, expect, it, vi } from "vitest";
import {
  SOLANA_SYSTEM_PROGRAM_ID,
  SPL_TOKEN_PROGRAM_ID,
} from "../src/launchpads.js";
import { SolanaRpcFallbackClient } from "../src/solana-rpc.js";

function rpcJson(result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("SolanaRpcFallbackClient", () => {
  it("identifies a Pump.fun bonding-curve vault PDA vs a standard System Program peer wallet", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      const address = body.params[0];

      if (address === "CurveVaultTokenAcct") {
        // SPL Token account whose authority is a Pump.fun bonding-curve PDA
        return rpcJson({
          value: {
            owner: SPL_TOKEN_PROGRAM_ID,
            executable: false,
            lamports: 2039280,
            data: {
              program: "spl-token",
              parsed: { type: "account", info: { owner: "PumpCurvePda" } },
            },
          },
        });
      }
      if (address === "PumpCurvePda") {
        return rpcJson({
          value: {
            owner: "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P", // Pump.fun program
            executable: false,
            lamports: 10000000,
            data: ["", "base64"],
          },
        });
      }
      if (address === "PeerDevWallet") {
        return rpcJson({
          value: {
            owner: SOLANA_SYSTEM_PROGRAM_ID,
            executable: false,
            lamports: 500000000,
            data: ["", "base64"],
          },
        });
      }
      return rpcJson({ value: null });
    });

    const rpc = new SolanaRpcFallbackClient({
      rpcUrl: "https://rpc.mock.local",
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const curveCheck = await rpc.classifyTransferSender("CurveVaultTokenAcct");
    expect(curveCheck.isBondingCurveProgramVault).toBe(true);
    expect(curveCheck.matchedLaunchpad).toBe("pump-fun");
    expect(curveCheck.isSystemWallet).toBe(false);

    const peerCheck = await rpc.classifyTransferSender("PeerDevWallet");
    expect(peerCheck.isBondingCurveProgramVault).toBe(false);
    expect(peerCheck.matchedLaunchpad).toBeNull();
    expect(peerCheck.isSystemWallet).toBe(true);
  });

  it("extracts the oldest native SOL funding source via getSignaturesForAddress + getTransaction", async () => {
    const fetchMock = vi.fn().mockImplementation(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { method: string; params: unknown[] };
      if (body.method === "getSignaturesForAddress") {
        return rpcJson([
          { signature: "sig_newest", slot: 200, err: null, blockTime: 1764700200 },
          { signature: "sig_oldest", slot: 100, err: null, blockTime: 1764700000 },
        ]);
      }
      if (body.method === "getTransaction") {
        expect(body.params[0]).toBe("sig_oldest");
        return rpcJson({
          slot: 100,
          blockTime: 1764700000,
          transaction: {
            message: {
              instructions: [
                {
                  program: "system",
                  programId: SOLANA_SYSTEM_PROGRAM_ID,
                  parsed: {
                    type: "transfer",
                    info: {
                      source: "ParentFunderWallet",
                      destination: "FreshSniperWallet",
                      lamports: 2_500_000_000,
                    },
                  },
                },
              ],
            },
          },
          meta: { innerInstructions: [] },
        });
      }
      return rpcJson(null);
    });

    const rpc = new SolanaRpcFallbackClient({
      rpcUrl: "https://rpc.mock.local",
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const funding = await rpc.getOldestSolFundingSource("FreshSniperWallet");
    expect(funding.funderAddress).toBe("ParentFunderWallet");
    expect(funding.fundingSignature).toBe("sig_oldest");
    expect(funding.solAmount).toBe(2.5);
    expect(funding.historyTruncated).toBe(false);
  });
});
