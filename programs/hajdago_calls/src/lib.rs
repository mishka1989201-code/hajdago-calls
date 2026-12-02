//! HajdaGo Calls
//!
//! Friends take YES or NO on a HajdaGo user's city challenge
//! ("3 new stamps by Sunday"). Stakes go into a parimutuel pool held by the
//! market account. After the deadline the HajdaGo oracle, which reads the
//! user's verified stamps, resolves the market. Winners claim their share.
//!
//! Devnet only. No real money.

use anchor_lang::prelude::*;
use anchor_lang::system_program;

declare_id!("2GNT3poAdiDQazRT7XrTCw6sPPPCPvY8nBRu9MEWP46i");

pub const MAX_QUESTION_LEN: usize = 120;
pub const MAX_CHALLENGE_ID_LEN: usize = 36;

#[program]
pub mod hajdago_calls {
    use super::*;

    /// Creates a YES/NO market for one challenge.
    /// `challenge_id` is the HajdaGo user id whose stamps decide the market.
    /// `oracle` is the HajdaGo key allowed to resolve it.
    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        challenge_id: String,
        question: String,
        target: u16,
        deadline: i64,
        oracle: Pubkey,
    ) -> Result<()> {
        require!(target > 0, CallsError::ZeroTarget);
        require!(question.len() <= MAX_QUESTION_LEN, CallsError::QuestionTooLong);
        require!(
            challenge_id.len() <= MAX_CHALLENGE_ID_LEN,
            CallsError::ChallengeIdTooLong
        );
        let now = Clock::get()?.unix_timestamp;
        require!(deadline > now, CallsError::DeadlineInPast);

        let market = &mut ctx.accounts.market;
        market.creator = ctx.accounts.creator.key();
        market.oracle = oracle;
        market.market_id = market_id;
        market.challenge_id = challenge_id;
        market.question = question;
        market.target = target;
        market.start = now;
        market.deadline = deadline;
        market.yes_pool = 0;
        market.no_pool = 0;
        market.status = MarketStatus::Open;
        market.bump = ctx.bumps.market;

        emit!(MarketCreated {
            market: market.key(),
            creator: market.creator,
            deadline,
        });
        Ok(())
    }

    /// Opens the caller's (empty) position in a market. The web client sends it
    /// in the same transaction as the first `buy_position`.
    pub fn open_position(ctx: Context<OpenPosition>) -> Result<()> {
        let position = &mut ctx.accounts.position;
        position.user = ctx.accounts.user.key();
        position.market = ctx.accounts.market.key();
        position.yes_amount = 0;
        position.no_amount = 0;
        position.claimed = false;
        position.bump = ctx.bumps.position;
        Ok(())
    }

    /// Stakes `amount` lamports on YES (`side = true`) or NO (`side = false`).
    pub fn buy_position(ctx: Context<BuyPosition>, side: bool, amount: u64) -> Result<()> {
        require!(amount > 0, CallsError::ZeroAmount);
        let now = Clock::get()?.unix_timestamp;
        {
            let market = &ctx.accounts.market;
            require!(market.status == MarketStatus::Open, CallsError::MarketClosed);
            require!(now < market.deadline, CallsError::MarketClosed);
        }

        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.market.to_account_info(),
                },
            ),
            amount,
        )?;

        let market = &mut ctx.accounts.market;
        let position = &mut ctx.accounts.position;
        if side {
            market.yes_pool = market.yes_pool.checked_add(amount).ok_or(CallsError::Overflow)?;
            position.yes_amount = position.yes_amount.checked_add(amount).ok_or(CallsError::Overflow)?;
        } else {
            market.no_pool = market.no_pool.checked_add(amount).ok_or(CallsError::Overflow)?;
            position.no_amount = position.no_amount.checked_add(amount).ok_or(CallsError::Overflow)?;
        }

        emit!(PositionTaken {
            market: market.key(),
            user: position.user,
            side,
            amount,
        });
        Ok(())
    }

    /// Called by the HajdaGo oracle after the deadline.
    /// `outcome`: 1 = YES (challenge done), 0 = NO, 2 = VOID (refund everyone).
    pub fn resolve(ctx: Context<Resolve>, outcome: u8) -> Result<()> {
        let market = &mut ctx.accounts.market;
        require!(market.status == MarketStatus::Open, CallsError::AlreadyResolved);
        let now = Clock::get()?.unix_timestamp;
        // VOID is allowed at any time (e.g. challenge cancelled); YES/NO only after the deadline.
        if outcome != 2 {
            require!(now >= market.deadline, CallsError::TooEarly);
        }
        market.status = match outcome {
            0 => MarketStatus::ResolvedNo,
            1 => MarketStatus::ResolvedYes,
            2 => MarketStatus::Void,
            _ => return err!(CallsError::BadOutcome),
        };
        emit!(MarketResolved {
            market: market.key(),
            outcome,
        });
        Ok(())
    }

    /// Pays the caller's share after resolution.
    pub fn claim(ctx: Context<Claim>) -> Result<()> {
        let market = &ctx.accounts.market;
        let position = &mut ctx.accounts.position;
        require!(!position.claimed, CallsError::AlreadyClaimed);

        let payout = payout_for(
            market.status,
            market.yes_pool,
            market.no_pool,
            position.yes_amount,
            position.no_amount,
        )?;
        require!(payout > 0, CallsError::NothingToClaim);

        position.claimed = true;

        // The market account is owned by this program, so lamports move directly.
        let market_info = ctx.accounts.market.to_account_info();
        let rent_floor = Rent::get()?.minimum_balance(market_info.data_len());
        let available = market_info
            .lamports()
            .checked_sub(rent_floor)
            .ok_or(CallsError::Overflow)?;
        let payout = payout.min(available);
        **market_info.try_borrow_mut_lamports()? -= payout;
        **ctx.accounts.user.to_account_info().try_borrow_mut_lamports()? += payout;

        emit!(Claimed {
            market: market_info.key(),
            user: ctx.accounts.user.key(),
            amount: payout,
        });
        Ok(())
    }
}

/// Parimutuel payout. Winners split the whole pool in proportion to their stake.
/// If nobody backed the winning side, or the market is void, stakes are refunded.
pub fn payout_for(
    status: MarketStatus,
    yes_pool: u64,
    no_pool: u64,
    yes_amount: u64,
    no_amount: u64,
) -> Result<u64> {
    let total = (yes_pool as u128) + (no_pool as u128);
    let refund = (yes_amount as u128) + (no_amount as u128);
    let value: u128 = match status {
        MarketStatus::Open => return err!(CallsError::NotResolved),
        MarketStatus::Void => refund,
        MarketStatus::ResolvedYes => {
            if yes_pool == 0 {
                refund
            } else {
                (yes_amount as u128) * total / (yes_pool as u128)
            }
        }
        MarketStatus::ResolvedNo => {
            if no_pool == 0 {
                refund
            } else {
                (no_amount as u128) * total / (no_pool as u128)
            }
        }
    };
    u64::try_from(value).map_err(|_| error!(CallsError::Overflow))
}

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(
        init,
        payer = creator,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", creator.key().as_ref(), &market_id.to_le_bytes()],
        bump
    )]
    pub market: Account<'info, Market>,
    #[account(mut)]
    pub creator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OpenPosition<'info> {
    pub market: Account<'info, Market>,
    #[account(
        init,
        payer = user,
        space = 8 + Position::INIT_SPACE,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct BuyPosition<'info> {
    #[account(mut)]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump = position.bump,
        has_one = user,
        has_one = market,
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Resolve<'info> {
    #[account(mut, has_one = oracle @ CallsError::NotOracle)]
    pub market: Account<'info, Market>,
    pub oracle: Signer<'info>,
}

#[derive(Accounts)]
pub struct Claim<'info> {
    #[account(mut)]
    pub market: Account<'info, Market>,
    #[account(
        mut,
        seeds = [b"position", market.key().as_ref(), user.key().as_ref()],
        bump = position.bump,
        has_one = user,
        has_one = market,
    )]
    pub position: Account<'info, Position>,
    #[account(mut)]
    pub user: Signer<'info>,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub oracle: Pubkey,
    pub market_id: u64,
    #[max_len(MAX_CHALLENGE_ID_LEN)]
    pub challenge_id: String,
    #[max_len(MAX_QUESTION_LEN)]
    pub question: String,
    /// New verified HajdaGo stamps needed between `start` and `deadline` for YES.
    pub target: u16,
    /// Unix time the market was created; stamps before it do not count.
    pub start: i64,
    pub deadline: i64,
    pub yes_pool: u64,
    pub no_pool: u64,
    pub status: MarketStatus,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub market: Pubkey,
    pub user: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub claimed: bool,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum MarketStatus {
    Open,
    ResolvedYes,
    ResolvedNo,
    Void,
}

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub creator: Pubkey,
    pub deadline: i64,
}

#[event]
pub struct PositionTaken {
    pub market: Pubkey,
    pub user: Pubkey,
    pub side: bool,
    pub amount: u64,
}

#[event]
pub struct MarketResolved {
    pub market: Pubkey,
    pub outcome: u8,
}

#[event]
pub struct Claimed {
    pub market: Pubkey,
    pub user: Pubkey,
    pub amount: u64,
}

#[error_code]
pub enum CallsError {
    #[msg("Question is longer than 120 bytes")]
    QuestionTooLong,
    #[msg("Challenge id is longer than 36 bytes")]
    ChallengeIdTooLong,
    #[msg("Deadline must be in the future")]
    DeadlineInPast,
    #[msg("Amount must be above zero")]
    ZeroAmount,
    #[msg("Market is closed for new positions")]
    MarketClosed,
    #[msg("Market is already resolved")]
    AlreadyResolved,
    #[msg("Only the HajdaGo oracle can resolve this market")]
    NotOracle,
    #[msg("Deadline has not passed yet")]
    TooEarly,
    #[msg("Outcome must be 0 (NO), 1 (YES) or 2 (VOID)")]
    BadOutcome,
    #[msg("Market is not resolved yet")]
    NotResolved,
    #[msg("Already claimed")]
    AlreadyClaimed,
    #[msg("Nothing to claim")]
    NothingToClaim,
    #[msg("Target must be at least one stamp")]
    ZeroTarget,
    #[msg("Arithmetic overflow")]
    Overflow,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn winners_split_whole_pool() {
        // 3 SOL on YES (2 + 1), 1 SOL on NO, YES wins.
        let p = payout_for(MarketStatus::ResolvedYes, 3, 1, 2, 0).unwrap();
        assert_eq!(p, 2); // 2 * 4 / 3 = 2 (floor)
        let p = payout_for(MarketStatus::ResolvedYes, 3_000, 1_000, 2_000, 0).unwrap();
        assert_eq!(p, 2_666);
        let p = payout_for(MarketStatus::ResolvedYes, 3_000, 1_000, 1_000, 0).unwrap();
        assert_eq!(p, 1_333);
    }

    #[test]
    fn losers_get_nothing() {
        let p = payout_for(MarketStatus::ResolvedYes, 3_000, 1_000, 0, 1_000).unwrap();
        assert_eq!(p, 0);
    }

    #[test]
    fn empty_winning_side_refunds() {
        let p = payout_for(MarketStatus::ResolvedNo, 3_000, 0, 1_000, 0).unwrap();
        assert_eq!(p, 1_000);
    }

    #[test]
    fn void_refunds_both_sides() {
        let p = payout_for(MarketStatus::Void, 3_000, 1_000, 500, 200).unwrap();
        assert_eq!(p, 700);
    }

    #[test]
    fn open_market_cannot_pay() {
        assert!(payout_for(MarketStatus::Open, 1, 1, 1, 1).is_err());
    }
}
