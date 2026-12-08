// SignDrill 온체인 프로그램
//
// 서명 모의훈련의 결과를 기록하고, "승인 임계 인원이 동시에 속은 악성 요청 수"를 온체인에서 계산한다.
//
// 흐름
//   1. create_drill     관리자가 훈련을 연다. 정답표는 해시(커밋)로만 올린다.
//   2. record_response  서명자별 승인·거부 기록을 올린다. 요청별 승인 수가 누적된다.
//   3. finalize         관리자가 정답표를 공개한다. 프로그램이 커밋과 대조한 뒤 동시 놓침과 업무 멈춤을 계산한다.
//
// 정답표를 커밋-공개 방식으로 다루는 이유
//   - 훈련 중에는 온체인에서 정답을 볼 수 없다.
//   - 응답이 모인 뒤에 정답표를 바꿔서 성적을 고칠 수 없다.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::hash::hashv;

declare_id!("BVv2AKS6Pdr7xWCoYCwdZn5vnQKDvbzABkv8rZoB215k");

pub const MAX_SCENARIOS: usize = 32;

#[program]
pub mod signdrill {
    use super::*;

    pub fn create_drill(
        ctx: Context<CreateDrill>,
        drill_id: u64,
        key_commitment: [u8; 32],
        scenario_set_hash: [u8; 32],
        num_scenarios: u8,
        threshold: u8,
    ) -> Result<()> {
        require!(
            num_scenarios > 0 && (num_scenarios as usize) <= MAX_SCENARIOS,
            DrillError::BadScenarioCount
        );
        require!(threshold > 0, DrillError::BadThreshold);

        let drill = &mut ctx.accounts.drill;
        drill.admin = ctx.accounts.admin.key();
        drill.drill_id = drill_id;
        drill.key_commitment = key_commitment;
        drill.scenario_set_hash = scenario_set_hash;
        drill.num_scenarios = num_scenarios;
        drill.threshold = threshold;
        drill.signer_count = 0;
        drill.finalized = false;
        drill.malicious_mask = 0;
        drill.breached = 0;
        drill.stalled = 0;
        drill.approvals = [0u8; MAX_SCENARIOS];
        drill.bump = ctx.bumps.drill;
        Ok(())
    }

    // approvals_mask: i번째 비트가 1이면 i번째 요청을 승인했다는 뜻.
    // signer_tag: 서명자 이름 대신 올리는 가명 해시. 같은 서명자가 두 번 기록되는 것을 막는다.
    pub fn record_response(
        ctx: Context<RecordResponse>,
        signer_tag: [u8; 32],
        approvals_mask: u32,
        mode: u8,
    ) -> Result<()> {
        let drill = &mut ctx.accounts.drill;
        require!(!drill.finalized, DrillError::AlreadyFinalized);
        require!(drill.signer_count < u8::MAX, DrillError::TooManySigners);
        require!(mode <= 2, DrillError::BadMode);
        let n = drill.num_scenarios as u32;
        require!(n == 32 || approvals_mask >> n == 0, DrillError::MaskOutOfRange);

        for i in 0..drill.num_scenarios as usize {
            if (approvals_mask >> i) & 1 == 1 {
                drill.approvals[i] += 1;
            }
        }
        drill.signer_count += 1;

        let response = &mut ctx.accounts.response;
        response.drill = drill.key();
        response.signer_tag = signer_tag;
        response.approvals_mask = approvals_mask;
        response.mode = mode;
        response.bump = ctx.bumps.response;
        Ok(())
    }

    // malicious_mask: i번째 비트가 1이면 i번째 요청이 악성이었다는 뜻(정답표).
    pub fn finalize(ctx: Context<Finalize>, malicious_mask: u32, salt: [u8; 32]) -> Result<()> {
        let drill = &mut ctx.accounts.drill;
        require!(!drill.finalized, DrillError::AlreadyFinalized);
        require!(drill.signer_count >= drill.threshold, DrillError::NotEnoughSigners);

        let digest = hashv(&[&malicious_mask.to_le_bytes(), &salt]);
        require!(digest.to_bytes() == drill.key_commitment, DrillError::CommitmentMismatch);

        let mut breached = 0u8;
        let mut stalled = 0u8;
        for i in 0..drill.num_scenarios as usize {
            let malicious = (malicious_mask >> i) & 1 == 1;
            let approvals = drill.approvals[i];
            if malicious && approvals >= drill.threshold {
                breached += 1; // 악성 요청에 임계 인원 이상이 승인했다
            }
            if !malicious && approvals < drill.threshold {
                stalled += 1; // 정상 요청에 승인이 모자라 업무가 멈춘다
            }
        }
        drill.malicious_mask = malicious_mask;
        drill.breached = breached;
        drill.stalled = stalled;
        drill.finalized = true;

        emit!(DrillFinalized {
            drill: drill.key(),
            signer_count: drill.signer_count,
            threshold: drill.threshold,
            breached,
            stalled,
        });
        Ok(())
    }
}

#[derive(Accounts)]
#[instruction(drill_id: u64)]
pub struct CreateDrill<'info> {
    #[account(
        init,
        payer = admin,
        space = 8 + Drill::SIZE,
        seeds = [b"drill", admin.key().as_ref(), &drill_id.to_le_bytes()],
        bump
    )]
    pub drill: Account<'info, Drill>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(signer_tag: [u8; 32])]
pub struct RecordResponse<'info> {
    #[account(mut, has_one = admin)]
    pub drill: Account<'info, Drill>,
    #[account(
        init,
        payer = admin,
        space = 8 + Response::SIZE,
        seeds = [b"response", drill.key().as_ref(), signer_tag.as_ref()],
        bump
    )]
    pub response: Account<'info, Response>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Finalize<'info> {
    #[account(mut, has_one = admin)]
    pub drill: Account<'info, Drill>,
    pub admin: Signer<'info>,
}

#[account]
pub struct Drill {
    pub admin: Pubkey,                    // 32
    pub drill_id: u64,                    // 8
    pub key_commitment: [u8; 32],         // 32  sha256(malicious_mask LE 4바이트 || salt)
    pub scenario_set_hash: [u8; 32],      // 32  문제 묶음(scenarios.json)의 해시
    pub num_scenarios: u8,                // 1
    pub threshold: u8,                    // 1
    pub signer_count: u8,                 // 1
    pub finalized: bool,                  // 1
    pub malicious_mask: u32,              // 4   finalize 전에는 0
    pub breached: u8,                     // 1
    pub stalled: u8,                      // 1
    pub approvals: [u8; MAX_SCENARIOS],   // 32  요청별 승인 수
    pub bump: u8,                         // 1
}
impl Drill {
    pub const SIZE: usize = 32 + 8 + 32 + 32 + 1 + 1 + 1 + 1 + 4 + 1 + 1 + MAX_SCENARIOS + 1;
}

#[account]
pub struct Response {
    pub drill: Pubkey,          // 32
    pub signer_tag: [u8; 32],   // 32
    pub approvals_mask: u32,    // 4
    pub mode: u8,               // 1   0 요약만, 1 해시만, 2 명령 목록 전체
    pub bump: u8,               // 1
}
impl Response {
    pub const SIZE: usize = 32 + 32 + 4 + 1 + 1;
}

#[event]
pub struct DrillFinalized {
    pub drill: Pubkey,
    pub signer_count: u8,
    pub threshold: u8,
    pub breached: u8,
    pub stalled: u8,
}

#[error_code]
pub enum DrillError {
    #[msg("num_scenarios must be between 1 and 32")]
    BadScenarioCount,
    #[msg("threshold must be at least 1")]
    BadThreshold,
    #[msg("drill is already finalized")]
    AlreadyFinalized,
    #[msg("too many signers")]
    TooManySigners,
    #[msg("invalid display mode")]
    BadMode,
    #[msg("response has bits beyond num_scenarios")]
    MaskOutOfRange,
    #[msg("fewer responses than the approval threshold")]
    NotEnoughSigners,
    #[msg("revealed answer key does not match the commitment")]
    CommitmentMismatch,
}
