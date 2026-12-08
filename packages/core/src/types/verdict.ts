import type { PayloadCitation } from "./coingecko.js";
import type { SolFundingSource } from "../solana-rpc.js";

export type VouchaVerdictTier =
  | "VERIFIED_COPYABLE"
  | "ORGANIC_BUT_UNCOPYABLE"
  | "MIXED_PROVENANCE"
  | "STAGED_PNL_REFUSE"
  | "INSUFFICIENT_ACTIVITY";

export type CopyTradeGateDecision = "ALLOW" | "BLOCK";

export interface TransferSeededFlag {
  code: "TRANSFER_SEEDED_SUPPLY";
  token_mint: string;
  token_symbol: string;
  launchpad: string | null;
  unfunded_sell_pct: number;
  unfunded_pnl_usd: number;
  inbound_transfer_sender: string | null;
  matches_developer_address: boolean;
}

export interface DevHandoffFlag {
  code: "DEV_HANDOFF";
  token_mint: string;
  token_symbol: string;
  developer_address: string;
  inbound_amount: number;
}

export interface AnomalousTradesFlag {
  code: "ANOMALOUS_TRADES_DETECTED";
  anomalous_trade_count: number;
  anomalous_volume_usd: number;
  anomalous_volume_pct: number;
}

export interface WashLoopFlag {
  code: "WASH_LOOP_DETECTED";
  wash_pair_count: number;
  wash_volume_usd: number;
  max_block_delta: number;
}

export interface UncopyableSniperFlag {
  code: "UNCOPYABLE_SNIPER";
  median_copy_window_sec: number;
  required_min_sec: number;
  sample_positions: number;
}

export interface HistoricalPnlOutsideWindowFlag {
  code: "HISTORICAL_PNL_OUTSIDE_WINDOW";
  headline_realized_pnl_usd: number;
  trades_in_window: number;
}

export interface TruncatedHistoryFlag {
  code: "TRUNCATED_HISTORY";
  transfers_truncated: boolean;
  trades_truncated: boolean;
}

export type VouchaFlag =
  | TransferSeededFlag
  | DevHandoffFlag
  | AnomalousTradesFlag
  | WashLoopFlag
  | UncopyableSniperFlag
  | HistoricalPnlOutsideWindowFlag
  | TruncatedHistoryFlag;

export interface TokenProvenanceBreakdown {
  token_mint: string;
  symbol: string;
  name: string;
  launchpad: string | null;
  headline_realized_pnl_usd: number;
  transfer_seeded_pnl_usd: number;
  anomalous_wash_pnl_usd: number;
  organic_realized_pnl_usd: number;
  bought_token_amount: number;
  sold_token_amount: number;
  unfunded_token_amount: number;
  curve_pda_excluded_amount: number;
  unfunded_sell_pct: number;
  copy_window_sec: number | null;
  developer_address: string | null;
  dev_handoff_detected: boolean;
}

export interface VouchaAuditResult {
  agent: "voucha-v1";
  wallet_address: string;
  network: "solana";
  audit_timestamp: string;
  launchpads_detected: string[];
  headline_realized_pnl_usd: number;
  organic_realized_pnl_usd: number;
  organic_profit_ratio: number;
  anomalous_volume_ratio: number;
  median_copy_window_sec: number | null;
  required_min_copy_window_sec: number;
  verdict: VouchaVerdictTier;
  copy_trade_gate: CopyTradeGateDecision;
  flags: VouchaFlag[];
  token_breakdowns: TokenProvenanceBreakdown[];
  oldest_sol_funding: SolFundingSource | null;
  api_calls_made: number;
  citations: PayloadCitation[];
  evidence_merkle_root: string;
  solana_attestation_sig: string | null;
}
