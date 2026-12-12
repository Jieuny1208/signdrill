// SignDrill 온체인 프로그램
//
// 서명 모의훈련의 결과를 기록하고, "승인 임계 인원이 동시에 속은 악성 요청 수"를 체인에서 계산한다.
//
// 명령 (첫 바이트가 명령 번호)
//   0 create_drill     관리자가 훈련을 연다. 정답표는 해시(커밋)로만 올린다.
//   1 record_response  서명자별 승인·거부 기록을 올린다. 요청별 승인 수가 누적된다.
//   2 finalize         관리자가 정답표를 공개한다. 커밋과 대조한 뒤 동시 놓침과 업무 멈춤을 계산한다.
//   3 submit_response  서명자가 자기 키로 서명해 자기 응답을 직접 올린다. 관리자 서명이 필요 없다.
//
// 응답을 올리는 두 길
//   - submit_response: 서명자 본인의 서명이 있어야 기록된다. 한 키는 한 훈련에 한 번만 낼 수 있고,
//     관리자를 포함해 누구도 남의 응답을 대신 내거나 고칠 수 없다.
//   - record_response: 종이나 오프라인으로 모은 응답을 관리자가 옮겨 적는 길. 계정 태그가 달라 체인에서 구분된다.
//
// 정답표를 커밋-공개 방식으로 다루는 이유
//   - 훈련 중에는 체인에서 정답을 볼 수 없다.
//   - 응답이 모인 뒤에 정답표를 바꿔서 성적을 고칠 수 없다.

#![allow(deprecated)]

use solana_program::{
    account_info::{next_account_info, AccountInfo},
    entrypoint,
    entrypoint::ProgramResult,
    hash::hashv,
    msg,
    program::invoke_signed,
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction,
    sysvar::Sysvar,
};

entrypoint!(process_instruction);

pub const MAX_SCENARIOS: usize = 32;

// 계정 구조 (바이트 위치)
//   Drill    : 0 태그 8 | 8 admin 32 | 40 drill_id 8 | 48 정답표 커밋 32 | 80 문제 묶음 해시 32
//              | 112 요청 수 | 113 임계 인원 | 114 서명자 수 | 115 마감 여부 | 116 정답표 4
//              | 120 동시 놓침 | 121 업무 멈춤 | 122 요청별 승인 수 32 | 154 bump
//   Response : 0 태그 8 | 8 drill 32 | 40 가명 해시 또는 서명자 공개키 32 | 72 승인 비트 4 | 76 표시 방식 | 77 bump
//              태그 sdResp01 = 관리자가 옮겨 적은 응답, sdResp02 = 서명자가 직접 서명해 낸 응답
pub const DRILL_TAG: &[u8; 8] = b"sdDrill1";
pub const RESPONSE_TAG: &[u8; 8] = b"sdResp01";
pub const SELF_RESPONSE_TAG: &[u8; 8] = b"sdResp02";
pub const DRILL_SIZE: usize = 155;
pub const RESPONSE_SIZE: usize = 78;

// 오류 번호
const E_BAD_SCENARIO_COUNT: u32 = 1; // 요청 수는 1~32
const E_BAD_THRESHOLD: u32 = 2; // 임계 인원은 1 이상
const E_ALREADY_FINALIZED: u32 = 3; // 이미 마감된 훈련
const E_TOO_MANY_SIGNERS: u32 = 4;
const E_BAD_MODE: u32 = 5; // 표시 방식은 0~2
const E_MASK_OUT_OF_RANGE: u32 = 6; // 응답에 요청 수를 넘는 비트가 있음
const E_NOT_ENOUGH_SIGNERS: u32 = 7; // 응답한 서명자가 임계 인원보다 적음
const E_COMMITMENT_MISMATCH: u32 = 8; // 공개한 정답표가 커밋과 다름
const E_WRONG_ADDRESS: u32 = 9; // 계정 주소가 PDA 규칙과 다름
const E_NOT_ADMIN: u32 = 10; // 훈련을 연 관리자가 아님

fn err(code: u32) -> ProgramError {
    ProgramError::Custom(code)
}

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let (tag, rest) = data.split_first().ok_or(ProgramError::InvalidInstructionData)?;
    match tag {
        0 => create_drill(program_id, accounts, rest),
        1 => record_response(program_id, accounts, rest),
        2 => finalize(program_id, accounts, rest),
        3 => submit_response(program_id, accounts, rest),
        _ => Err(ProgramError::InvalidInstructionData),
    }
}

// 데이터: drill_id 8 | 정답표 커밋 32 | 문제 묶음 해시 32 | 요청 수 1 | 임계 인원 1
// 계정: [쓰기] drill PDA, [서명·쓰기] admin, system program
fn create_drill(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 74 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let drill = next_account_info(iter)?;
    let admin = next_account_info(iter)?;
    let system_program = next_account_info(iter)?;
    if !admin.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }

    let drill_id = &data[0..8];
    let num_scenarios = data[72];
    let threshold = data[73];
    if num_scenarios == 0 || num_scenarios as usize > MAX_SCENARIOS {
        return Err(err(E_BAD_SCENARIO_COUNT));
    }
    if threshold == 0 {
        return Err(err(E_BAD_THRESHOLD));
    }

    let (expected, bump) = Pubkey::find_program_address(&[b"drill", admin.key.as_ref(), drill_id], program_id);
    if expected != *drill.key {
        return Err(err(E_WRONG_ADDRESS));
    }
    if !drill.data_is_empty() {
        return Err(ProgramError::AccountAlreadyInitialized);
    }

    let lamports = Rent::get()?.minimum_balance(DRILL_SIZE);
    invoke_signed(
        &system_instruction::create_account(admin.key, drill.key, lamports, DRILL_SIZE as u64, program_id),
        &[admin.clone(), drill.clone(), system_program.clone()],
        &[&[b"drill", admin.key.as_ref(), drill_id, &[bump]]],
    )?;

    let mut d = drill.try_borrow_mut_data()?;
    d[0..8].copy_from_slice(DRILL_TAG);
    d[8..40].copy_from_slice(admin.key.as_ref());
    d[40..48].copy_from_slice(drill_id);
    d[48..80].copy_from_slice(&data[8..40]);
    d[80..112].copy_from_slice(&data[40..72]);
    d[112] = num_scenarios;
    d[113] = threshold;
    d[154] = bump;
    Ok(())
}

// 훈련 계정이 이 프로그램 것이고, 서명한 관리자가 훈련을 연 사람인지 확인한다.
fn check_drill(program_id: &Pubkey, drill: &AccountInfo, admin: &AccountInfo) -> ProgramResult {
    if drill.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }
    if !admin.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }
    let d = drill.try_borrow_data()?;
    if d.len() != DRILL_SIZE || &d[0..8] != DRILL_TAG {
        return Err(ProgramError::InvalidAccountData);
    }
    if &d[8..40] != admin.key.as_ref() {
        return Err(err(E_NOT_ADMIN));
    }
    Ok(())
}

// 데이터: 가명 해시 32 | 승인 비트 4 (i번째 비트가 1이면 i번째 요청을 승인) | 표시 방식 1
// 계정: [쓰기] drill, [쓰기] response PDA, [서명·쓰기] admin, system program
fn record_response(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 37 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let drill = next_account_info(iter)?;
    let response = next_account_info(iter)?;
    let admin = next_account_info(iter)?;
    let system_program = next_account_info(iter)?;
    check_drill(program_id, drill, admin)?;

    let signer_tag = &data[0..32];
    let mask = u32::from_le_bytes([data[32], data[33], data[34], data[35]]);
    let mode = data[36];

    let (num_scenarios, signer_count) = {
        let d = drill.try_borrow_data()?;
        if d[115] != 0 {
            return Err(err(E_ALREADY_FINALIZED));
        }
        (d[112], d[114])
    };
    if signer_count == u8::MAX {
        return Err(err(E_TOO_MANY_SIGNERS));
    }
    if mode > 2 {
        return Err(err(E_BAD_MODE));
    }
    if (num_scenarios as u32) < 32 && (mask >> (num_scenarios as u32)) != 0 {
        return Err(err(E_MASK_OUT_OF_RANGE));
    }

    // 같은 가명 해시로는 계정을 두 번 만들 수 없으므로 한 서명자가 두 번 기록되지 않는다.
    let (expected, bump) =
        Pubkey::find_program_address(&[b"response", drill.key.as_ref(), signer_tag], program_id);
    if expected != *response.key {
        return Err(err(E_WRONG_ADDRESS));
    }
    if !response.data_is_empty() {
        return Err(ProgramError::AccountAlreadyInitialized);
    }
    let lamports = Rent::get()?.minimum_balance(RESPONSE_SIZE);
    invoke_signed(
        &system_instruction::create_account(admin.key, response.key, lamports, RESPONSE_SIZE as u64, program_id),
        &[admin.clone(), response.clone(), system_program.clone()],
        &[&[b"response", drill.key.as_ref(), signer_tag, &[bump]]],
    )?;
    {
        let mut r = response.try_borrow_mut_data()?;
        r[0..8].copy_from_slice(RESPONSE_TAG);
        r[8..40].copy_from_slice(drill.key.as_ref());
        r[40..72].copy_from_slice(signer_tag);
        r[72..76].copy_from_slice(&mask.to_le_bytes());
        r[76] = mode;
        r[77] = bump;
    }

    let mut d = drill.try_borrow_mut_data()?;
    for i in 0..num_scenarios as usize {
        if (mask >> i) & 1 == 1 {
            d[122 + i] += 1;
        }
    }
    d[114] = signer_count + 1;
    Ok(())
}

// 데이터: 승인 비트 4 | 표시 방식 1
// 계정: [쓰기] drill, [쓰기] response PDA, [서명] 서명자, [서명·쓰기] 수수료 지불자, system program
// 서명자 본인의 서명이 없으면 실패한다. 수수료 지불자는 임대료와 수수료만 내며 응답 내용에 관여하지 못한다.
fn submit_response(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 5 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let drill = next_account_info(iter)?;
    let response = next_account_info(iter)?;
    let signer = next_account_info(iter)?;
    let payer = next_account_info(iter)?;
    let system_program = next_account_info(iter)?;
    if drill.owner != program_id {
        return Err(ProgramError::IncorrectProgramId);
    }
    if !signer.is_signer || !payer.is_signer {
        return Err(ProgramError::MissingRequiredSignature);
    }

    let mask = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);
    let mode = data[4];
    let (num_scenarios, signer_count) = {
        let d = drill.try_borrow_data()?;
        if d.len() != DRILL_SIZE || &d[0..8] != DRILL_TAG {
            return Err(ProgramError::InvalidAccountData);
        }
        if d[115] != 0 {
            return Err(err(E_ALREADY_FINALIZED));
        }
        (d[112], d[114])
    };
    if signer_count == u8::MAX {
        return Err(err(E_TOO_MANY_SIGNERS));
    }
    if mode > 2 {
        return Err(err(E_BAD_MODE));
    }
    if (num_scenarios as u32) < 32 && (mask >> (num_scenarios as u32)) != 0 {
        return Err(err(E_MASK_OUT_OF_RANGE));
    }

    // 주소가 서명자 공개키로 정해지므로 한 키는 한 훈련에 한 번만 낼 수 있다.
    let (expected, bump) =
        Pubkey::find_program_address(&[b"response", drill.key.as_ref(), signer.key.as_ref()], program_id);
    if expected != *response.key {
        return Err(err(E_WRONG_ADDRESS));
    }
    if !response.data_is_empty() {
        return Err(ProgramError::AccountAlreadyInitialized);
    }
    let lamports = Rent::get()?.minimum_balance(RESPONSE_SIZE);
    invoke_signed(
        &system_instruction::create_account(payer.key, response.key, lamports, RESPONSE_SIZE as u64, program_id),
        &[payer.clone(), response.clone(), system_program.clone()],
        &[&[b"response", drill.key.as_ref(), signer.key.as_ref(), &[bump]]],
    )?;
    {
        let mut r = response.try_borrow_mut_data()?;
        r[0..8].copy_from_slice(SELF_RESPONSE_TAG);
        r[8..40].copy_from_slice(drill.key.as_ref());
        r[40..72].copy_from_slice(signer.key.as_ref());
        r[72..76].copy_from_slice(&mask.to_le_bytes());
        r[76] = mode;
        r[77] = bump;
    }

    let mut d = drill.try_borrow_mut_data()?;
    for i in 0..num_scenarios as usize {
        if (mask >> i) & 1 == 1 {
            d[122 + i] += 1;
        }
    }
    d[114] = signer_count + 1;
    msg!("response submitted and signed by signer: count={}", signer_count + 1);
    Ok(())
}

// 데이터: 정답표 4 (i번째 비트가 1이면 i번째 요청이 악성) | salt 32
// 계정: [쓰기] drill, [서명] admin
fn finalize(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    if data.len() != 36 {
        return Err(ProgramError::InvalidInstructionData);
    }
    let iter = &mut accounts.iter();
    let drill = next_account_info(iter)?;
    let admin = next_account_info(iter)?;
    check_drill(program_id, drill, admin)?;

    let mut d = drill.try_borrow_mut_data()?;
    if d[115] != 0 {
        return Err(err(E_ALREADY_FINALIZED));
    }
    let num_scenarios = d[112] as usize;
    let threshold = d[113];
    let signer_count = d[114];
    if signer_count < threshold {
        return Err(err(E_NOT_ENOUGH_SIGNERS));
    }

    // 공개한 정답표가 훈련을 열 때 올린 커밋과 같은지 확인한다.
    let digest = hashv(&[&data[0..4], &data[4..36]]);
    if digest.to_bytes()[..] != d[48..80] {
        return Err(err(E_COMMITMENT_MISMATCH));
    }
    let malicious_mask = u32::from_le_bytes([data[0], data[1], data[2], data[3]]);

    let mut breached = 0u8;
    let mut stalled = 0u8;
    for i in 0..num_scenarios {
        let malicious = (malicious_mask >> i) & 1 == 1;
        let approvals = d[122 + i];
        if malicious && approvals >= threshold {
            breached += 1; // 악성 요청에 임계 인원 이상이 승인했다
        }
        if !malicious && approvals < threshold {
            stalled += 1; // 정상 요청에 승인이 모자라 업무가 멈춘다
        }
    }
    d[116..120].copy_from_slice(&malicious_mask.to_le_bytes());
    d[120] = breached;
    d[121] = stalled;
    d[115] = 1;

    msg!(
        "drill finalized: signers={} threshold={} breached={} stalled={}",
        signer_count,
        threshold,
        breached,
        stalled
    );
    Ok(())
}
