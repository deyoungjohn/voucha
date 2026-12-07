import type { LeaderboardEntry } from "./leaderboard";

/**
 * Real, live-audited Solana mainnet trader snapshots collected from CoinGecko Solana Wallet API.
 * Refreshed automatically on a 6-hour background schedule and persisted to disk.
 */
export const REAL_LEADERBOARD_SEED: readonly LeaderboardEntry[] = [
  {
    "walletAddress": "ASVzakePP6GNg9r95d4LPZHJDMXun6L6E4um4pu5ybJk",
    "displayName": "Naruza",
    "attributionSource": "Publicly attributed",
    "verdict": "VERIFIED_COPYABLE",
    "copyTradeGate": "ALLOW",
    "headlineRealizedPnlUsd": 329370.05,
    "organicRealizedPnlUsd": 285888.3,
    "organicProfitRatio": 0.868,
    "collapsePct": 13.2,
    "medianCopyWindowSec": 2832,
    "launchpads": [
      "pump-fun",
      "pumpswap",
      "raydium-launchlab"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0xe2f705a2e5e72ab28e921c437555913edfffde9ab433ffe192f351ac30e70e8a",
    "verdictPda": "J3aBU16GsHVqm1aoMbP767hAmqmyYHuHYE22wi1CwXdo",
    "auditedAtIso": "2026-12-07T11:38:37.577Z"
  },
  {
    "walletAddress": "DU323DieHUGPmYamp6A4Ai1V4YSYgRi35mGpzJGrjf7k",
    "displayName": "Toxic weast",
    "attributionSource": "Publicly attributed",
    "verdict": "VERIFIED_COPYABLE",
    "copyTradeGate": "ALLOW",
    "headlineRealizedPnlUsd": 196432.51,
    "organicRealizedPnlUsd": 158949.28,
    "organicProfitRatio": 0.8092,
    "collapsePct": 19.1,
    "medianCopyWindowSec": 62.5,
    "launchpads": [
      "pump-fun",
      "pumpswap",
      "stonkfun"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x27dd50a78d6552eb156efb358285939358872b92ab1606c1590cc18fdc4a5910",
    "verdictPda": "7aPW2bVDRCM9fvRMqNTnepQT3xiTqrCiSYEZnWh9QVaX",
    "auditedAtIso": "2026-12-07T11:38:49.891Z"
  },
  {
    "walletAddress": "2fg5QD1eD7rzNNCsvnhmXFm5hqNgwTTG8p7kQ6f3rx6f",
    "displayName": "Cupsey",
    "attributionSource": "Publicly attributed",
    "verdict": "MIXED_PROVENANCE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 2826044.71,
    "organicRealizedPnlUsd": 1420680.48,
    "organicProfitRatio": 0.5027,
    "collapsePct": 49.7,
    "medianCopyWindowSec": null,
    "launchpads": [
      "meteora-dbc",
      "pump-fun",
      "pumpswap",
      "stonkfun"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0xb252a2b228f5726c66a6c849205c54b9daa053fbc289891157e08b3332c5003b",
    "verdictPda": "HKdnrPrDprWperLsyuuaKh4wEtTuejfL5tdDCnF2LYD3",
    "auditedAtIso": "2026-12-07T11:39:03.500Z"
  },
  {
    "walletAddress": "DuQabFqdC9eeBULVa7TTdZYxe8vK8ct5DZr4Xcf7docy",
    "displayName": "Orangie",
    "attributionSource": "Publicly attributed",
    "verdict": "MIXED_PROVENANCE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 559232.88,
    "organicRealizedPnlUsd": 409388.35,
    "organicProfitRatio": 0.7321,
    "collapsePct": 26.8,
    "medianCopyWindowSec": null,
    "launchpads": [
      "pump-fun"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x50285274ab8a1127d112c0ad3918f7e30ef5ac8e72a213f31ffdcd58b9f0a5d3",
    "verdictPda": "7EVBhZx4uEbLF8aCBAH25TDzgmUZLyu7NHQtQQWwdnn9",
    "auditedAtIso": "2026-12-07T11:39:10.554Z"
  },
  {
    "walletAddress": "XDgpjPubjN5soLAFmAMjD2uVR1XZxUKgNpMU6Eo97H7",
    "displayName": "Cented",
    "attributionSource": "Publicly attributed",
    "verdict": "MIXED_PROVENANCE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 1701712.79,
    "organicRealizedPnlUsd": 705848.91,
    "organicProfitRatio": 0.4148,
    "collapsePct": 58.5,
    "medianCopyWindowSec": null,
    "launchpads": [],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x6f5b186bc27e7f671bfb4544a810d1e5a287cd808a5c4481f6bdb4d66c577000",
    "verdictPda": "3N7UKvW3cqcvgUyrD26bP7cB5bggF1futSnGCTxyv3x8",
    "auditedAtIso": "2026-12-07T11:39:13.066Z"
  },
  {
    "walletAddress": "CyaE1VxvBrahnPWkqm5VsdCvyS2QmNht2UFrKJHga54o",
    "displayName": "Cented FN",
    "attributionSource": "Publicly attributed",
    "verdict": "STAGED_PNL_REFUSE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 3293015.27,
    "organicRealizedPnlUsd": 2137247.03,
    "organicProfitRatio": 0.649,
    "collapsePct": 35.1,
    "medianCopyWindowSec": 96,
    "launchpads": [
      "pump-fun",
      "pumpswap"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0xf3d9f4cd2f71bb6ac1257a06247cea3f7ad0fbc448eee68a6e20430bd3d2ea30",
    "verdictPda": "7U6vZUP4vmvcGaZS8BHQSQnuoUk39g9AGjsMchMTto7r",
    "auditedAtIso": "2026-12-07T11:39:22.430Z"
  },
  {
    "walletAddress": "thor35EFFJS6xWHxthH5YUgNLxzcCrCKufHDg3GE67H",
    "displayName": "Oracle Dev",
    "attributionSource": "Publicly attributed",
    "verdict": "STAGED_PNL_REFUSE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 8941.85,
    "organicRealizedPnlUsd": 491.89,
    "organicProfitRatio": 0.055,
    "collapsePct": 94.5,
    "medianCopyWindowSec": null,
    "launchpads": [],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0xef982c2bfc7c7cb9f1993319f50f19f97fa7d96930c16431338cd3351048fc28",
    "verdictPda": "GMrK6PPkiqNcrqHX8VTXUaj7V4XQgAPAFDbTKaPE8DST",
    "auditedAtIso": "2026-12-07T11:39:23.963Z"
  },
  {
    "walletAddress": "ve94tFcRnLnwMGf7e5mUXMyAkzzcS4qkzSKZGsQV4kk",
    "displayName": "+1M Whale",
    "attributionSource": "Publicly attributed",
    "verdict": "STAGED_PNL_REFUSE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 2336098.51,
    "organicRealizedPnlUsd": 819380.78,
    "organicProfitRatio": 0.3507,
    "collapsePct": 64.9,
    "medianCopyWindowSec": null,
    "launchpads": [],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x3451873c550428264892a0dd86d37536e4e8428e3c3265958ba5b0dae0658bf1",
    "verdictPda": "BbWGkBKNTsWb41hQxWQpGSA1GSGRxAW9BTZyXV97dUUE",
    "auditedAtIso": "2026-12-07T11:39:27.307Z"
  },
  {
    "walletAddress": "DYAn4XpAkN5mhiXkRB7dGq4Jadnx6XYgu8L5b3WGhbrt",
    "displayName": "The Doc",
    "attributionSource": "Publicly attributed",
    "verdict": "STAGED_PNL_REFUSE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 1250538.47,
    "organicRealizedPnlUsd": 809306.07,
    "organicProfitRatio": 0.6472,
    "collapsePct": 35.3,
    "medianCopyWindowSec": 1737,
    "launchpads": [
      "letsbonk-fun",
      "meteora-dbc",
      "pump-fun",
      "pumpswap",
      "stonkfun"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x9bbeff139459d51194c87efc6e26e629278ad5a5301495ea32f86c69e74fbe20",
    "verdictPda": "5CV1KX9LfAEfZVJCNbFDre6mskjhbSbLCyoMuMukGS5t",
    "auditedAtIso": "2026-12-07T11:39:36.857Z"
  },
  {
    "walletAddress": "8oQoMhfBQnRspn7QtNAq2aPThRE4q94kLSTwaaFQvRgs",
    "displayName": "big bags bobby",
    "attributionSource": "Publicly attributed",
    "verdict": "STAGED_PNL_REFUSE",
    "copyTradeGate": "BLOCK",
    "headlineRealizedPnlUsd": 1758548.89,
    "organicRealizedPnlUsd": 1315257.08,
    "organicProfitRatio": 0.7479,
    "collapsePct": 25.2,
    "medianCopyWindowSec": 16.5,
    "launchpads": [
      "bags-fm",
      "pump-fun",
      "pumpswap",
      "raydium-launchlab"
    ],
    "primaryFlag": "TRANSFER_SEEDED_SUPPLY",
    "evidenceMerkleRoot": "0x4ed40c7950bb9dde4f07e4cdbed0c7c05a0239e6c9bab5ac97bf087ab60a96db",
    "verdictPda": "2xiqE2JQMkzP8toZe8QxX6s6FxcmgYV9T1vLnVZ6tbdy",
    "auditedAtIso": "2026-12-07T11:39:54.887Z"
  }
];
