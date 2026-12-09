import { Connection, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, VersionedTransaction } from "@solana/web3.js";

export type AnchorStage = "connecting" | "building" | "signing" | "confirming";

export interface AnchorTxResult {
  signature: string;
  signerAccount: string;
  networkLabel: "Solana Mainnet" | "Solana Devnet";
  solscanUrl: string;
  explorerUrl: string;
  unsignedTxBase64: string;
  confirmed: boolean;
}

interface SolanaWalletProvider {
  isPhantom?: boolean;
  isBackpack?: boolean;
  isSolflare?: boolean;
  publicKey?: { toString: () => string } | null;
  connect?: () => Promise<{ publicKey?: { toString: () => string } } | void>;
  signTransaction?: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAndSendTransaction?: (
    tx: Transaction | VersionedTransaction,
    options?: { skipPreflight?: boolean; preflightCommitment?: string },
  ) => Promise<string | { signature: string }>;
}

const DEFAULT_DEVNET_RPC =
  process.env.NEXT_PUBLIC_SOLANA_ATTESTATION_RPC_URL ?? "https://api.devnet.solana.com";

function shorten(addr: string, head = 6, tail = 4): string {
  if (addr.length <= head + tail + 3) return addr;
  return `${addr.slice(0, head)}...${addr.slice(-tail)}`;
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function detectSolanaProvider(): SolanaWalletProvider | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    phantom?: { solana?: SolanaWalletProvider };
    backpack?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    solana?: SolanaWalletProvider;
  };
  const candidates = [
    win.phantom?.solana,
    win.backpack?.solana,
    win.solflare,
    win.solana,
  ].filter((p): p is SolanaWalletProvider => Boolean(p && typeof p.connect === "function"));

  if (candidates.length === 0) return null;
  const preferred = candidates.find(
    (p) =>
      typeof p.signTransaction === "function" ||
      typeof p.signAndSendTransaction === "function",
  );
  return preferred ?? candidates[0] ?? null;
}

export async function anchorAuditOnDevnet(opts: {
  walletAddress: string;
  onStage?: (stage: AnchorStage) => void;
}): Promise<AnchorTxResult> {
  const { walletAddress, onStage } = opts;

  onStage?.("connecting");
  const provider = detectSolanaProvider();
  if (!provider || !provider.connect) {
    throw new Error(
      "No Solana browser wallet detected. Install or unlock Phantom, Backpack, or Solflare to sign and anchor this receipt on Solana Devnet.",
    );
  }

  const connected = await provider.connect();
  const signerAccount =
    connected?.publicKey?.toString() ?? provider.publicKey?.toString() ?? "";
  if (!signerAccount) {
    throw new Error("Wallet connected, but no public key was returned. Unlock your wallet and try again.");
  }

  onStage?.("building");
  const res = await fetch(
    `/api/actions/voucha/${encodeURIComponent(walletAddress)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ account: signerAccount }),
    },
  );
  const data = (await res.json()) as { transaction?: string; error?: string };
  if (!res.ok || !data.transaction) {
    throw new Error(data.error ?? "Failed to build Solana Memo proof transaction.");
  }

  const unsignedTxBase64 = data.transaction;
  const tx = Transaction.from(base64ToUint8Array(unsignedTxBase64));

  onStage?.("signing");
  const connection = new Connection(DEFAULT_DEVNET_RPC, "confirmed");
  let signature = "";

  try {
    if (typeof provider.signTransaction === "function") {
      const signedTx = await provider.signTransaction(tx);
      signature = await connection.sendRawTransaction(signedTx.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
    } else if (typeof provider.signAndSendTransaction === "function") {
      const sent = await provider.signAndSendTransaction(tx, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      signature = typeof sent === "string" ? sent : sent.signature;
    } else {
      throw new Error(
        "Connected wallet does not support signTransaction or signAndSendTransaction.",
      );
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (/user rejected|rejected the request|cancelled|canceled/i.test(raw)) {
      throw new Error("Transaction approval was cancelled in your wallet.");
    }
    if (
      /attempt to debit an account|insufficient lamports|insufficient funds|no record of a prior credit/i.test(
        raw,
      )
    ) {
      throw new Error(
        `Your connected Devnet wallet (${shorten(signerAccount)}) has 0 Devnet SOL for transaction fees. Fund it at https://faucet.solana.com and try again.`,
      );
    }
    throw new Error(raw || "Failed to sign and broadcast Memo transaction on Solana Devnet.");
  }

  if (!signature) {
    throw new Error("Wallet signed the transaction, but no signature was returned.");
  }

  onStage?.("confirming");
  let confirmed = false;
  try {
    const latest = await connection.getLatestBlockhash("confirmed");
    const status = await connection.confirmTransaction(
      {
        signature,
        blockhash: tx.recentBlockhash ?? latest.blockhash,
        lastValidBlockHeight: latest.lastValidBlockHeight,
      },
      "confirmed",
    );
    confirmed = !status.value.err;
  } catch {
    // Still return the broadcasted signature & explorer links if confirmation polling times out
    confirmed = false;
  }

  const isMainnet =
    DEFAULT_DEVNET_RPC.includes("mainnet") && !DEFAULT_DEVNET_RPC.includes("devnet");
  const clusterQuery = isMainnet ? "" : "?cluster=devnet";
  return {
    signature,
    signerAccount,
    networkLabel: isMainnet ? "Solana Mainnet" : "Solana Devnet",
    solscanUrl: `https://solscan.io/tx/${signature}${clusterQuery}`,
    explorerUrl: `https://explorer.solana.com/tx/${signature}${clusterQuery}`,
    unsignedTxBase64,
    confirmed,
  };
}

export async function executeBoundedJupiterCopyTrade(opts: {
  outputMint: string;
  amountSol: number;
  slippageBps: number;
  onStage?: (stage: AnchorStage) => void;
}): Promise<{ signature: string; explorerUrl: string }> {
  opts.onStage?.("connecting");
  const provider = detectSolanaProvider();
  if (!provider || !provider.connect) {
    throw new Error(
      "No Solana browser wallet detected. Install or unlock Phantom, Backpack, or Solflare to sign a bounded Jupiter swap.",
    );
  }
  const connected = await provider.connect();
  const userPublicKey =
    connected?.publicKey?.toString() ?? provider.publicKey?.toString() ?? "";
  if (!userPublicKey) {
    throw new Error("Wallet connected, but no public key was returned.");
  }

  opts.onStage?.("building");
  const resp = await fetch("/api/v1/agent/swap", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      userPublicKey,
      outputMint: opts.outputMint,
      amountSol: opts.amountSol,
      slippageBps: opts.slippageBps,
    }),
  });
  const data = (await resp.json()) as { swapTransaction?: string; error?: string };
  if (!resp.ok || !data.swapTransaction) {
    throw new Error(data.error ?? "Failed to build bounded Jupiter swap transaction.");
  }

  const tx = VersionedTransaction.deserialize(base64ToUint8Array(data.swapTransaction));
  opts.onStage?.("signing");
  let signature = "";
  try {
    if (typeof provider.signAndSendTransaction === "function") {
      const res = await provider.signAndSendTransaction(tx, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
      signature = typeof res === "string" ? res : res.signature;
    } else if (typeof provider.signTransaction === "function") {
      const signed = await provider.signTransaction(tx);
      const mainnetRpc =
        process.env.NEXT_PUBLIC_SOLANA_MAINNET_RPC_URL ?? "https://api.mainnet-beta.solana.com";
      const connection = new Connection(mainnetRpc, "confirmed");
      signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        preflightCommitment: "confirmed",
      });
    } else {
      throw new Error("Connected wallet does not support signing versioned transactions.");
    }
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (/user rejected|rejected the request|cancelled|canceled/i.test(raw)) {
      throw new Error("Swap approval was cancelled in your wallet.");
    }
    throw new Error(raw || "Failed to execute Jupiter swap.");
  }

  return {
    signature,
    explorerUrl: `https://explorer.solana.com/tx/${signature}`,
  };
}


export async function connectBrowserSolanaWallet(): Promise<{
  publicKey: string;
  providerName: string;
}> {
  const provider = detectSolanaProvider();
  if (!provider || !provider.connect) {
    throw new Error(
      "No Solana browser wallet detected. Install or unlock Phantom, Backpack, or Solflare.",
    );
  }
  const connected = await provider.connect();
  const publicKey = connected?.publicKey?.toString() ?? provider.publicKey?.toString() ?? "";
  if (!publicKey) {
    throw new Error("Wallet connected, but no public key was returned.");
  }
  const providerName = provider.isPhantom
    ? "Phantom"
    : provider.isBackpack
      ? "Backpack"
      : provider.isSolflare
        ? "Solflare"
        : "Solana Wallet";
  return { publicKey, providerName };
}

export async function fundAgentVaultFromBrowserWallet(opts: {
  destinationAddress: string;
  amountSol: number;
}): Promise<{ signature: string; explorerUrl: string }> {
  const provider = detectSolanaProvider();
  if (!provider || !provider.connect) {
    throw new Error("No Solana browser wallet detected (Phantom, Backpack, or Solflare).");
  }
  const connected = await provider.connect();
  const fromStr = connected?.publicKey?.toString() ?? provider.publicKey?.toString() ?? "";
  if (!fromStr) {
    throw new Error("Unlock your browser wallet to fund your Voucha agent vault.");
  }

  const rpcUrl =
    process.env.NEXT_PUBLIC_SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
  const connection = new Connection(rpcUrl, "confirmed");
  const fromPubkey = new PublicKey(fromStr);
  const toPubkey = new PublicKey(opts.destinationAddress);
  const lamports = Math.round(Math.max(0.005, Math.min(1, opts.amountSol)) * LAMPORTS_PER_SOL);

  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  const tx = new Transaction({ feePayer: fromPubkey, recentBlockhash: blockhash }).add(
    SystemProgram.transfer({ fromPubkey, toPubkey, lamports }),
  );

  let signature = "";
  if (typeof provider.signAndSendTransaction === "function") {
    const res = await provider.signAndSendTransaction(tx);
    signature = typeof res === "string" ? res : res.signature;
  } else if (typeof provider.signTransaction === "function") {
    const signed = await provider.signTransaction(tx);
    signature = await connection.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  } else {
    throw new Error("Connected wallet does not support transaction signing.");
  }

  await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
  const isDevnet = rpcUrl.toLowerCase().includes("devnet");
  return {
    signature,
    explorerUrl: isDevnet
      ? `https://explorer.solana.com/tx/${signature}?cluster=devnet`
      : `https://explorer.solana.com/tx/${signature}`,
  };
}
