use anchor_lang::prelude::*;

declare_id!("VchVd11111111111111111111111111111111111111");

#[program]
pub mod voucha_verdict {
    use super::*;

    /// Upserts a deterministic Voucha Dual-Gate verdict PDA for an audited Solana wallet.
    pub fn upsert_verdict(
        ctx: Context<UpsertVerdict>,
        verdict: u8,
        orpr_bps: u16,
        median_copy_window_sec: u32,
        flags_bitmask: u16,
        evidence_hash: [u8; 32],
        ttl_secs: u32,
    ) -> Result<()> {
        require!(verdict <= 3, VouchaError::InvalidVerdictCode);
        require!(orpr_bps <= 10_000, VouchaError::InvalidOrprBps);

        let clock = Clock::get()?;
        let account = &mut ctx.accounts.verdict_account;
        account.audited_wallet = ctx.accounts.audited_wallet.key();
        account.authority = ctx.accounts.authority.key();
        account.verdict = verdict;
        account.orpr_bps = orpr_bps;
        account.median_copy_window_sec = median_copy_window_sec;
        account.flags_bitmask = flags_bitmask;
        account.evidence_hash = evidence_hash;
        account.audited_at = clock.unix_timestamp;
        account.ttl_secs = if ttl_secs == 0 { 86_400 } else { ttl_secs };
        Ok(())
    }

    /// Fail-closed composable CPI gate callable by any Solana vault or copy-trade program.
    pub fn require_copyable(ctx: Context<RequireCopyable>) -> Result<()> {
        let clock = Clock::get()?;
        let v = &ctx.accounts.verdict_account;
        require!(v.verdict == 3, VouchaError::WalletNotVouchaVerified);
        require!(
            clock.unix_timestamp - v.audited_at <= v.ttl_secs as i64,
            VouchaError::VerdictExpired
        );
        Ok(())
    }
}

#[account]
pub struct VouchaVerdictAccount {
    pub audited_wallet: Pubkey,      // 32 bytes
    pub authority: Pubkey,           // 32 bytes
    pub verdict: u8,                 // 0=REFUSE, 1=MIXED, 2=UNCOPYABLE, 3=VERIFIED_COPYABLE
    pub orpr_bps: u16,               // 0..10000
    pub median_copy_window_sec: u32, // median first-buy to first-sell seconds
    pub flags_bitmask: u16,          // TRANSFER_SEEDED, DEV_HANDOFF, WASH, SNIPER, SOL_CLUSTER
    pub evidence_hash: [u8; 32],     // SHA-256 evidence Merkle root
    pub audited_at: i64,             // Unix timestamp
    pub ttl_secs: u32,               // Freshness window (default 86400s)
}

#[derive(Accounts)]
pub struct UpsertVerdict<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    /// CHECK: Audited wallet pubkey used strictly as PDA seed.
    pub audited_wallet: UncheckedAccount<'info>,
    #[account(
        init_if_needed,
        payer = authority,
        space = 8 + 117,
        seeds = [b"voucha_verdict", audited_wallet.key().as_ref()],
        bump
    )]
    pub verdict_account: Account<'info, VouchaVerdictAccount>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RequireCopyable<'info> {
    /// CHECK: Audited wallet pubkey used strictly as PDA seed.
    pub audited_wallet: UncheckedAccount<'info>,
    #[account(
        seeds = [b"voucha_verdict", audited_wallet.key().as_ref()],
        bump
    )]
    pub verdict_account: Account<'info, VouchaVerdictAccount>,
}

#[error_code]
pub enum VouchaError {
    #[msg("Invalid verdict code (expected 0..3).")]
    InvalidVerdictCode,
    #[msg("Invalid ORPR basis points (expected 0..10000).")]
    InvalidOrprBps,
    #[msg("Wallet is not Voucha VERIFIED_COPYABLE.")]
    WalletNotVouchaVerified,
    #[msg("Voucha verdict attestation has expired.")]
    VerdictExpired,
}
