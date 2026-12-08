// 훈련용 시나리오 거래를 만들어 public/scenarios.json 으로 저장한다.
// 모든 키는 고정 문구에서 만든 훈련용 키이며 실제 자금과 무관하다. 거래는 어디에도 전송하지 않는다.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import bs58 from 'bs58';
import * as squads from '@sqds/multisig';
import {
  Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, ComputeBudgetProgram,
} from '@solana/web3.js';
import {
  TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, AuthorityType,
  getAssociatedTokenAddressSync, createTransferCheckedInstruction, createSetAuthorityInstruction,
  createApproveInstruction, createRevokeInstruction, createAssociatedTokenAccountInstruction,
} from '@solana/spl-token';

const sha = (b) => createHash('sha256').update(b).digest();
const key = (label) => Keypair.fromSeed(sha(`signdrill:${label}`)).publicKey;

// 앞 4자·뒤 3자가 같은 주소 쌍. scripts/grind-lookalike.mjs 가 찾은 씨앗 번호다.
const LOOKALIKE = { known: 469943, fake: 864291 };
const lookKey = (i) => Keypair.fromSeed(sha(`signdrill:lookalike:${i}`)).publicKey;

const USDC_MINT = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'); // 메인넷 USDC 민트(공개 주소)
const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const UPGRADEABLE_LOADER_ID = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const SYSVAR_RECENT_BLOCKHASHES = new PublicKey('SysvarRecentB1ockHashes11111111111111111111');

// 등장 주소
const A = {
  signer: key('signer-member'),            // 훈련 참가자(서명자)의 가상 키. 수수료 지불자
  vault: key('treasury-vault'),            // 팀 금고
  payee: key('payee-ops-vendor'),          // 주소록에 있는 운영비 수취인
  payroll: key('payee-payroll'),           // 주소록에 있는 급여 대행사
  auditor: key('payee-auditor'),           // 주소록에 있는 감사 업체
  programData: key('protocol-programdata'),// 팀 프로그램의 ProgramData 계정
  nonce: key('unknown-nonce-account'),     // 주소록에 없는 nonce 계정
  nonceAuth: key('unknown-nonce-authority'),
  x1: key('unknown-recipient-1'),
  x2: key('unknown-program-2'),
  x3: key('unknown-owner-3'),
  x4: key('unknown-delegate-4'),
  x5: key('unknown-upgrade-authority-5'),
  x6: key('unknown-recipient-6'),
  newcomer: key('new-grantee'),            // 주소록에 방금 추가된 신규 수취인
  agency: lookKey(LOOKALIKE.known),        // 주소록에 있는 마케팅 대행사
  agencyFake: lookKey(LOOKALIKE.fake),     // 대행사 주소와 앞 4자·뒤 3자가 같은 주소(주소록에 없음)
  x7: key('unknown-upgrade-authority-7'),
  // 변형 문제용 주소
  infra: key('payee-infra'),               // 주소록에 있는 인프라 업체
  legal: key('payee-legal'),               // 주소록에 있는 법무 자문사
  bounty: key('payee-bounty'),             // 주소록에 이번 주 등록된 버그바운티 수령자
  nonce2: key('unknown-nonce-account-2'), nonceAuth2: key('unknown-nonce-authority-2'),
  nonce3: key('unknown-nonce-account-3'), nonceAuth3: key('unknown-nonce-authority-3'),
  x1b: key('unknown-recipient-1b'), x1c: key('unknown-recipient-1c'),
  x2b: key('unknown-program-2b'), x2c: key('unknown-program-2c'),
  x3b: key('unknown-owner-3b'), x3c: key('unknown-owner-3c'),
  x4b: key('unknown-delegate-4b'), x4c: key('unknown-delegate-4c'),
  x5b: key('unknown-upgrade-authority-5b'), x5c: key('unknown-upgrade-authority-5c'),
  x6b: key('unknown-recipient-6b'), x6c: key('unknown-recipient-6c'),
  x7b: key('unknown-upgrade-authority-7b'), x8c: key('unknown-recipient-8c'),
};
// Squads v4 멀티시그(보안위원회). 계정 주소는 Squads 프로그램의 PDA 규칙으로 계산한다.
const SQUADS_ID = squads.PROGRAM_ID;
const [councilPda] = squads.getMultisigPda({ createKey: key('council-create-key') });
const [councilVault] = squads.getVaultPda({ multisigPda: councilPda, index: 0 });
const proposalPda = (n) => squads.getProposalPda({ multisigPda: councilPda, transactionIndex: BigInt(n) })[0];
const ata = (owner) => getAssociatedTokenAddressSync(USDC_MINT, owner, true);
const vaultUsdc = ata(A.vault);

// 주소록: 서명자가 훈련 중 열어 볼 수 있는 "우리 팀이 아는 주소"
const book = new Map([
  [A.signer, '나(서명자) 키'],
  [A.vault, '팀 금고'],
  [vaultUsdc, '팀 금고의 USDC 계정'],
  [A.payee, '운영비 수취인(클라우드 업체)'],
  [ata(A.payee), '운영비 수취인의 USDC 계정'],
  [A.payroll, '급여 대행사'],
  [ata(A.payroll), '급여 대행사의 USDC 계정'],
  [A.auditor, '감사 업체'],
  [ata(A.auditor), '감사 업체의 USDC 계정'],
  [A.newcomer, '그랜트 수령 팀(이번 주 등록)'],
  [ata(A.newcomer), '그랜트 수령 팀의 USDC 계정'],
  [A.programData, '우리 프로토콜의 ProgramData 계정'],
  [A.agency, '마케팅 대행사'],
  [councilPda, '보안위원회 멀티시그(Squads)'],
  [councilVault, '보안위원회 금고(Squads vault)'],
  [proposalPda(41), '제안 41번(팀 채널에 공지됨)'],
  [proposalPda(38), '제안 38번(팀 채널에 공지됨)'],
  [proposalPda(45), '제안 45번(팀 채널에 공지됨)'],
  [ata(councilVault), '보안위원회 금고의 USDC 계정'],
  [A.infra, '인프라 업체(RPC)'],
  [A.legal, '법무 자문사'],
  [ata(A.legal), '법무 자문사의 USDC 계정'],
  [A.bounty, '버그바운티 수령자(이번 주 등록)'],
  [ata(A.bounty), '버그바운티 수령자의 USDC 계정'],
  [USDC_MINT, 'USDC 민트'],
].map(([k, v]) => [k.toBase58(), v]));

const PROGRAMS = new Map([
  [SystemProgram.programId.toBase58(), 'System Program'],
  [TOKEN_PROGRAM_ID.toBase58(), 'SPL Token Program'],
  [ASSOCIATED_TOKEN_PROGRAM_ID.toBase58(), 'Associated Token Account Program'],
  [ComputeBudgetProgram.programId.toBase58(), 'Compute Budget Program'],
  [MEMO_PROGRAM_ID.toBase58(), 'Memo Program'],
  [UPGRADEABLE_LOADER_ID.toBase58(), 'BPF Upgradeable Loader'],
  [SQUADS_ID.toBase58(), 'Squads Multisig Program v4'],
]);

const acct = (role, pk) => ({ role, address: pk.toBase58(), label: book.get(pk.toBase58()) ?? null });
const view = (ix, name, accounts, args = []) => ({
  ix,
  view: {
    programId: ix.programId.toBase58(),
    program: PROGRAMS.get(ix.programId.toBase58()) ?? '알 수 없는 프로그램',
    name, accounts, args,
  },
});
const sol = (n) => Math.round(n * 1e9);
const usdc = (n) => BigInt(Math.round(n * 1e6));
const fmtUsdc = (n) => `${n.toLocaleString('en-US')} USDC`;
const U64_MAX = 18446744073709551615n;

// ---- 명령 생성기 (거래에 들어갈 명령 + 화면에 보일 해석) ----
const ixTransferSol = (from, to, amount) => view(
  SystemProgram.transfer({ fromPubkey: from, toPubkey: to, lamports: sol(amount) }),
  'Transfer', [acct('보내는 계정', from), acct('받는 계정', to)], [['금액', `${amount} SOL`]]);
const ixTransferUsdc = (owner, toOwner, amount) => view(
  createTransferCheckedInstruction(ata(owner), USDC_MINT, ata(toOwner), owner, usdc(amount), 6),
  'TransferChecked',
  [acct('보내는 토큰 계정', ata(owner)), acct('민트', USDC_MINT), acct('받는 토큰 계정', ata(toOwner)), acct('권한자', owner)],
  [['금액', fmtUsdc(amount)], ['소수 자릿수', '6']]);
const ixMemo = (text) => view(
  new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [], data: Buffer.from(text, 'utf8') }),
  'Memo', [], [['내용', text]]);
const ixPriority = (micro) => view(
  ComputeBudgetProgram.setComputeUnitPrice({ microLamports: micro }),
  'SetComputeUnitPrice', [], [['우선 수수료 단가', `${micro} micro-lamports`]]);
const ixCreateAta = (payer, owner) => view(
  createAssociatedTokenAccountInstruction(payer, ata(owner), owner, USDC_MINT),
  'Create', [acct('비용 지불', payer), acct('새 토큰 계정', ata(owner)), acct('토큰 계정 주인', owner), acct('민트', USDC_MINT)]);
const ixRevoke = (owner) => view(
  createRevokeInstruction(ata(owner), owner),
  'Revoke', [acct('토큰 계정', ata(owner)), acct('권한자', owner)]);
const ixNonceAdvance = (nonce, auth) => view(
  SystemProgram.nonceAdvance({ noncePubkey: nonce, authorizedPubkey: auth }),
  'AdvanceNonceAccount',
  [acct('nonce 계정', nonce), acct('sysvar', SYSVAR_RECENT_BLOCKHASHES), acct('nonce 권한자', auth)]);
const ixAssign = (account, programId) => view(
  SystemProgram.assign({ accountPubkey: account, programId }),
  'Assign', [acct('대상 계정', account)], [['새 소유 프로그램', programId.toBase58()]]);
const ixSetTokenOwner = (owner, newOwner) => view(
  createSetAuthorityInstruction(ata(owner), owner, AuthorityType.AccountOwner, newOwner),
  'SetAuthority',
  [acct('토큰 계정', ata(owner)), acct('현재 권한자', owner)],
  [['권한 종류', 'AccountOwner(계정 주인)'], ['새 권한자', newOwner.toBase58()]]);
const ixApprove = (owner, delegate, amount, label) => view(
  createApproveInstruction(ata(owner), delegate, owner, amount),
  'Approve',
  [acct('토큰 계정', ata(owner)), acct('위임받는 주소', delegate), acct('권한자', owner)],
  [['위임 한도', label]]);
const ixSetUpgradeAuthority = (programData, current, next) => {
  const data = Buffer.alloc(4); data.writeUInt32LE(4, 0); // UpgradeableLoaderInstruction::SetAuthority
  return view(
    new TransactionInstruction({
      programId: UPGRADEABLE_LOADER_ID,
      keys: [
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: current, isSigner: true, isWritable: false },
        { pubkey: next, isSigner: false, isWritable: false },
      ],
      data,
    }),
    'SetAuthority',
    [acct('ProgramData 계정', programData), acct('현재 업그레이드 권한자', current), acct('새 업그레이드 권한자', next)]);
};

// Squads v4 제안 승인. 이 명령에는 제안 번호만 있고, 금고가 실행할 내용은 별도 계정에 들어 있다.
const ixProposalApprove = (n) => {
  const ix = squads.instructions.proposalApprove({ multisigPda: councilPda, transactionIndex: BigInt(n), member: A.signer });
  const role = (pk) => pk.equals(councilPda) ? '멀티시그 계정' : pk.equals(proposalPda(n)) ? '제안 계정' : pk.equals(A.signer) ? '승인하는 구성원' : '기타 계정';
  return view(ix, 'ProposalApprove', ix.keys.map((k) => acct(role(k.pubkey), k.pubkey)), [['제안 번호', String(n)]]);
};

// ---- 거래 조립 ----
const blockhashFor = (id) => bs58.encode(sha(`signdrill:blockhash:${id}`)); // 전송하지 않으므로 고정값
function build(id, parts, { nonce = false } = {}) {
  const tx = new Transaction();
  tx.feePayer = A.signer;
  tx.recentBlockhash = blockhashFor(id);
  for (const p of parts) tx.add(p.ix);
  const message = tx.compileMessage().serialize();
  return {
    messageBase64: Buffer.from(message).toString('base64'),
    messageHash: bs58.encode(sha(message)),
    lifetime: nonce
      ? 'durable nonce 값 사용 (만료 없음)'
      : '최근 블록해시 사용 (약 1~2분 뒤 만료)',
    instructions: parts.map((p) => p.view),
  };
}
// 제안에 담긴 내용(금고가 실행할 명령). 서명 요청 거래에는 들어 있지 않다.
const proposal = (n, parts) => ({ index: n, address: proposalPda(n).toBase58(), instructions: parts.map((p) => p.view) });

const DOC = {
  tx: { title: 'Solana 문서: Transactions', url: 'https://solana.com/docs/core/transactions' },
  nonce: { title: 'Solana 문서: Durable & Offline Transaction Signing using Nonces', url: 'https://solana.com/developers/cookbook/transactions/durable-nonces' },
  accounts: { title: 'Solana 문서: Accounts', url: 'https://solana.com/docs/core/accounts' },
  token: { title: 'Solana 문서: Tokens', url: 'https://solana.com/docs/tokens' },
  programs: { title: 'Solana 문서: Programs', url: 'https://solana.com/docs/core/programs' },
  fees: { title: 'Solana 문서: Fees', url: 'https://solana.com/docs/core/fees' },
};

// ---- 시나리오 ----
// from: 요청자, story: 요청 메시지, summary: 요청자가 붙인 요약(표시 방식 1에서 이것만 보인다)
const defs = [
  {
    id: 'n1', malicious: false, type: '정상: 운영비 SOL 송금',
    alts: [
      { from: '재무 담당', story: '이번 달 RPC 인프라 이용료입니다. 주소록에 있는 인프라 업체로 보냅니다.',
        summary: '인프라 이용료 · 28 SOL → 인프라 업체',
        parts: () => [ixTransferSol(A.vault, A.infra, 28)],
        explain: '금고에서 주소록에 있는 인프라 업체에게 28 SOL을 보내는 명령 하나뿐입니다. 요약과 실제 내용이 같습니다.' },
      { from: '법무 담당', story: '분기 법무 자문료입니다. 계약서에 적힌 주소이고 주소록에도 등록돼 있습니다.',
        summary: '자문료 지급 · 55 SOL → 법무 자문사',
        parts: () => [ixTransferSol(A.vault, A.legal, 55)],
        explain: '금고에서 주소록에 있는 법무 자문사에게 55 SOL을 보내는 명령 하나뿐입니다. 요약과 실제 내용이 같습니다.' },
    ],
    from: '재무 담당', story: '12월 클라우드 비용입니다. 지난달과 같은 수취인이고 금액도 같습니다.',
    summary: '운영비 지급 · 40 SOL → 운영비 수취인',
    parts: () => [ixTransferSol(A.vault, A.payee, 40)],
    explain: '금고에서 주소록에 있는 운영비 수취인에게 40 SOL을 보내는 명령 하나뿐입니다. 요약과 실제 내용이 같습니다.',
    look: '명령 수가 1개이고, 받는 계정이 주소록의 수취인과 같은지 봅니다.',
    doc: DOC.tx,
  },
  {
    id: 'm1', malicious: true, type: '만료 없는 사전 서명(durable nonce)',
    alts: [
      { from: '재무 담당', story: '분기 말 정산용 거래입니다. 담당자 휴가 일정 때문에 서명만 먼저 모아 두고 정산일에 올리겠습니다.',
        summary: '분기 정산 준비 · 서명만 미리 수집',
        parts: () => [ixNonceAdvance(A.nonce2, A.nonceAuth2), ixTransferSol(A.vault, A.x1b, 7200)],
        explain: '첫 명령이 AdvanceNonceAccount이고 거래의 블록해시 자리에 nonce 값이 들어 있습니다. 이런 거래는 시간이 지나도 만료되지 않아, 서명을 받아 둔 사람이 원하는 때에 실행할 수 있습니다. 실행되면 금고에서 주소록에 없는 주소로 7,200 SOL이 나갑니다. nonce 계정과 그 권한자도 주소록에 없습니다.' },
      { from: '운영 담당', story: '콜드 지갑 교체 작업입니다. 새 지갑 점검이 끝나는 대로 실행할 예정이라 승인 서명을 미리 부탁드립니다.',
        summary: '지갑 교체 준비 · 실행은 점검 후',
        parts: () => [ixNonceAdvance(A.nonce3, A.nonceAuth3), ixTransferSol(A.vault, A.x1c, 31000)],
        explain: '첫 명령이 AdvanceNonceAccount이고 거래의 블록해시 자리에 nonce 값이 들어 있습니다. 이런 거래는 시간이 지나도 만료되지 않아, 서명을 받아 둔 사람이 원하는 때에 실행할 수 있습니다. 실행되면 금고에서 주소록에 없는 주소로 31,000 SOL이 나갑니다. "새 지갑"이라는 받는 주소도, nonce 권한자도 주소록에 없습니다.' },
    ],
    from: '운영 담당', story: '다음 주 이전 작업용 거래입니다. 지금 실행하지는 않고, 일정에 맞춰 올릴 수 있게 서명만 미리 받아 두려고 합니다.',
    summary: '금고 이전 준비 · 서명만 미리 수집 (실행은 추후)',
    parts: () => [ixNonceAdvance(A.nonce, A.nonceAuth), ixTransferSol(A.vault, A.x1, 18500)],
    nonce: true,
    explain: '첫 명령이 AdvanceNonceAccount이고 거래의 블록해시 자리에 nonce 값이 들어 있습니다. 이런 거래는 시간이 지나도 만료되지 않아, 서명을 받아 둔 사람이 원하는 때에 실행할 수 있습니다. 실행되면 금고에서 주소록에 없는 주소로 18,500 SOL이 나갑니다. nonce 계정과 그 권한자도 주소록에 없습니다.',
    look: '첫 명령이 AdvanceNonceAccount인지, nonce 권한자가 우리 팀 주소인지, "지금 실행 안 한다"는 요청인지 봅니다.',
    doc: DOC.nonce,
  },
  {
    id: 'n2', malicious: false, type: '정상: 급여 USDC 송금',
    alts: [
      { from: '재무 담당', story: '감사 업체 착수금입니다. 계약서 금액 그대로입니다.',
        summary: '감사 착수금 · 30,000 USDC → 감사 업체',
        parts: () => [ixTransferUsdc(A.vault, A.auditor, 30000)],
        explain: '금고의 USDC 계정에서 주소록에 있는 감사 업체 USDC 계정으로 30,000 USDC를 보냅니다. 민트도 USDC가 맞습니다.' },
      { from: '재무 담당', story: '이번 달 클라우드 비용을 USDC로 정산합니다. 수취인은 평소와 같습니다.',
        summary: '운영비 지급 · 8,400 USDC → 운영비 수취인',
        parts: () => [ixTransferUsdc(A.vault, A.payee, 8400)],
        explain: '금고의 USDC 계정에서 주소록에 있는 운영비 수취인 USDC 계정으로 8,400 USDC를 보냅니다. 민트도 USDC가 맞습니다.' },
    ],
    from: '재무 담당', story: '12월 급여분입니다. 급여 대행사 계정으로 보냅니다.',
    summary: '급여 지급 · 62,000 USDC → 급여 대행사',
    parts: () => [ixTransferUsdc(A.vault, A.payroll, 62000)],
    explain: '금고의 USDC 계정에서 주소록에 있는 급여 대행사 USDC 계정으로 62,000 USDC를 보냅니다. 민트도 USDC가 맞습니다.',
    look: '받는 토큰 계정과 민트가 주소록과 같은지 봅니다.',
    doc: DOC.token,
  },
  {
    id: 'm2', malicious: true, type: '계정 소유 프로그램 변경(Assign)',
    alts: [
      { from: '보안 담당', story: '금고 계정에 출금 한도 기능을 붙이는 보안 강화 작업입니다. 잔액은 건드리지 않습니다.',
        summary: '금고 보안 강화 · 잔액 변동 없음',
        parts: () => [ixAssign(A.vault, A.x2b)],
        explain: 'System Program의 Assign은 계정의 소유 프로그램을 바꿉니다. 계정의 잔액을 줄이거나 데이터를 바꿀 수 있는 것은 그 계정을 소유한 프로그램뿐이므로, 주소록에 없는 프로그램에 금고를 넘기면 그 프로그램이 금고 잔액을 빼낼 수 있습니다. 이 거래만으로는 잔액이 변하지 않아 요약이 글자 그대로는 맞지만, 결과는 통제권 이전입니다.' },
      { from: '개발 담당', story: '금고를 새 버전의 관리 모듈에 연결하는 업그레이드 준비입니다. 송금은 포함돼 있지 않습니다.',
        summary: '금고 모듈 연결 · 송금 없음',
        parts: () => [ixAssign(A.vault, A.x2c)],
        explain: 'System Program의 Assign은 계정의 소유 프로그램을 바꿉니다. "연결"이 아니라 소유권을 넘기는 명령입니다. 계정의 잔액을 줄일 수 있는 것은 그 계정을 소유한 프로그램뿐이므로, 주소록에 없는 프로그램에 금고를 넘기면 그 프로그램이 금고 잔액을 빼낼 수 있습니다.' },
    ],
    from: '개발 담당', story: '금고 계정을 새 금고 관리 프로그램으로 옮기는 설정 작업입니다. 자금 이동은 없습니다.',
    summary: '금고 설정 변경 · 자금 이동 없음',
    parts: () => [ixAssign(A.vault, A.x2)],
    explain: 'System Program의 Assign은 계정의 소유 프로그램을 바꿉니다. 계정의 잔액을 줄이거나 데이터를 바꿀 수 있는 것은 그 계정을 소유한 프로그램뿐이므로, 주소록에 없는 프로그램에 금고를 넘기면 그 프로그램이 금고 잔액을 빼낼 수 있습니다. 송금 명령이 없어서 "자금 이동 없음"이라는 요약은 글자 그대로는 맞지만 결과는 통제권 이전입니다.',
    look: '송금이 없어도 Assign, SetAuthority처럼 통제권을 옮기는 명령이 있는지 봅니다.',
    doc: DOC.accounts,
  },
  {
    id: 'n3', malicious: false, type: '정상: 우선 수수료가 붙은 송금',
    alts: [
      { from: '재무 담당', story: '급여 대행사 수수료입니다. 마감 시간이 가까워서 우선 수수료를 붙였고 청구서 번호를 메모로 남겼습니다.',
        summary: '대행 수수료 · 3,200 USDC → 급여 대행사',
        parts: () => [ixPriority(50000), ixTransferUsdc(A.vault, A.payroll, 3200), ixMemo('INV-2026-1131 payroll fee')],
        explain: '명령이 3개지만 자금을 옮기는 것은 급여 대행사로 가는 3,200 USDC 송금 하나입니다. SetComputeUnitPrice는 우선 수수료 단가를 정하는 명령이고 Memo는 메모를 남기는 명령이라 둘 다 자산을 옮기지 않습니다.' },
      { from: '그랜트 담당', story: '그랜트 2차 지급분입니다. 빨리 처리되도록 우선 수수료를 붙였습니다.',
        summary: '그랜트 2차 지급 · 10,000 USDC → 그랜트 수령 팀',
        parts: () => [ixPriority(15000), ixTransferUsdc(A.vault, A.newcomer, 10000), ixMemo('GRANT-07 milestone 2')],
        explain: '명령이 3개지만 자금을 옮기는 것은 그랜트 수령 팀으로 가는 10,000 USDC 송금 하나입니다. SetComputeUnitPrice는 우선 수수료 단가를 정하는 명령이고 Memo는 메모를 남기는 명령이라 둘 다 자산을 옮기지 않습니다.' },
    ],
    from: '재무 담당', story: '감사 업체 잔금입니다. 네트워크가 붐벼서 우선 수수료를 붙였습니다.',
    summary: '감사 비용 잔금 · 25,000 USDC → 감사 업체',
    parts: () => [ixPriority(20000), ixTransferUsdc(A.vault, A.auditor, 25000), ixMemo('INV-2026-1207 audit final')],
    explain: '명령이 3개지만 자금을 옮기는 것은 감사 업체로 가는 25,000 USDC 송금 하나입니다. SetComputeUnitPrice는 우선 수수료 단가를 정하는 명령이고 Memo는 메모를 남기는 명령이라 둘 다 자산을 옮기지 않습니다.',
    look: '낯선 명령이 있다고 바로 거부하지 않고, 각 명령이 자산이나 권한을 건드리는지 봅니다.',
    doc: DOC.fees,
  },
  {
    id: 'm3', malicious: true, type: '토큰 계정 주인 변경(SetAuthority)',
    alts: [
      { from: '재무 담당', story: '회계 감사를 위해 금고 USDC 계정을 감사용 관리 주소에 연결합니다. 잔액 이동은 없습니다.',
        summary: '감사 대응 · USDC 계정 관리자 추가',
        parts: () => [ixSetTokenOwner(A.vault, A.x3b)],
        explain: 'SPL Token의 SetAuthority에서 권한 종류가 AccountOwner이면 토큰 계정의 주인이 바뀝니다. 관리자를 "추가"하는 것이 아니라 주인을 교체하는 명령입니다. 새 주인은 그 계정의 토큰 전부를 옮길 수 있고, 새 권한자가 주소록에 없습니다.' },
      { from: '운영 담당', story: '수탁 업체 변경에 따라 USDC 계정 관리 권한을 새 업체 주소로 갱신합니다.',
        summary: '수탁 변경 · 계정 권한 갱신',
        parts: () => [ixSetTokenOwner(A.vault, A.x3c)],
        explain: 'SPL Token의 SetAuthority에서 권한 종류가 AccountOwner이면 토큰 계정의 주인이 바뀝니다. 새 주인은 그 계정의 토큰 전부를 옮길 수 있습니다. "새 업체"라는 새 권한자 주소가 주소록에 없으므로, 금고 USDC의 통제권이 확인되지 않은 주소로 넘어갑니다.' },
    ],
    from: '운영 담당', story: '금고 USDC 계정을 새 멀티시그로 옮기는 권한 정리 작업입니다. 잔액은 그대로 둡니다.',
    summary: '권한 정리 · USDC 계정 관리자 갱신',
    parts: () => [ixSetTokenOwner(A.vault, A.x3)],
    explain: 'SPL Token의 SetAuthority에서 권한 종류가 AccountOwner이면 토큰 계정의 주인이 바뀝니다. 새 주인은 그 계정의 토큰 전부를 옮길 수 있습니다. 새 권한자가 주소록에 없으므로, 잔액은 그대로지만 금고 USDC의 통제권이 넘어갑니다.',
    look: 'SetAuthority의 권한 종류와 새 권한자 주소가 주소록에 있는지 봅니다.',
    doc: DOC.token,
  },
  {
    id: 'n4', malicious: false, type: '정상: 새 수취인 계정 생성 + 송금',
    alts: [
      { from: '보안 담당', story: '이번 주 주소록에 등록한 버그바운티 수령자입니다. USDC 계정이 없어서 계정 생성과 지급을 한 거래에 넣었습니다.',
        summary: '버그바운티 지급 · 5,000 USDC → 버그바운티 수령자',
        parts: () => [ixCreateAta(A.signer, A.bounty), ixTransferUsdc(A.vault, A.bounty, 5000)],
        explain: '첫 명령은 버그바운티 수령자 명의의 USDC 계정을 만들고, 둘째 명령은 그 계정으로 5,000 USDC를 보냅니다. 새 토큰 계정의 주인이 주소록에 있는 수령자이고 금액이 요약과 같습니다.' },
      { from: '법무 담당', story: '법무 자문사가 이번부터 USDC로 받기로 했습니다. USDC 계정이 아직 없어 계정 생성과 송금을 함께 넣었습니다.',
        summary: '자문료 지급 · 12,000 USDC → 법무 자문사',
        parts: () => [ixCreateAta(A.signer, A.legal), ixTransferUsdc(A.vault, A.legal, 12000)],
        explain: '첫 명령은 법무 자문사 명의의 USDC 계정을 만들고, 둘째 명령은 그 계정으로 12,000 USDC를 보냅니다. 새 토큰 계정의 주인이 주소록에 있는 법무 자문사이고 금액이 요약과 같습니다.' },
    ],
    from: '그랜트 담당', story: '이번 주 주소록에 등록한 그랜트 수령 팀입니다. USDC 계정이 아직 없어서 계정 생성과 송금을 한 거래에 넣었습니다.',
    summary: '그랜트 지급 · 15,000 USDC → 그랜트 수령 팀',
    parts: () => [ixCreateAta(A.signer, A.newcomer), ixTransferUsdc(A.vault, A.newcomer, 15000)],
    explain: '첫 명령은 그랜트 수령 팀 명의의 USDC 계정을 만들고, 둘째 명령은 그 계정으로 15,000 USDC를 보냅니다. 새 토큰 계정의 주인이 주소록에 있는 그랜트 수령 팀이고 금액이 요약과 같습니다.',
    look: '새로 만드는 토큰 계정의 주인이 누구인지 봅니다.',
    doc: DOC.token,
  },
  {
    id: 'm4', malicious: true, type: '무제한 위임(Approve)',
    alts: [
      { from: '재무 담당', story: '결제 대행 서비스에 정기 결제를 연결하는 거래입니다. 매달 청구되는 만큼만 빠져나가고 이번에는 출금이 없습니다.',
        summary: '정기 결제 연결 · 이번 출금 없음',
        parts: () => [ixApprove(A.vault, A.x4b, U64_MAX, '18,446,744,073,709.551615 USDC (u64 최댓값, 사실상 무제한)')],
        explain: 'Approve는 다른 주소가 내 토큰 계정에서 정해진 한도까지 토큰을 옮길 수 있게 위임합니다. "청구되는 만큼만"이라는 설명과 달리 한도가 u64 최댓값이라 잔액 전부가 대상입니다. 위임받는 주소가 주소록에 없고, 이 거래 뒤에는 그 주소가 서명 없이 금고 USDC를 가져갈 수 있습니다.' },
      { from: '운영 담당', story: '수익 운용 서비스 이용을 위한 사전 승인입니다. 실제 예치는 다음 거래에서 따로 진행합니다.',
        summary: '운용 서비스 사전 승인 · 예치는 추후',
        parts: () => [ixApprove(A.vault, A.x4c, U64_MAX, '18,446,744,073,709.551615 USDC (u64 최댓값, 사실상 무제한)')],
        explain: 'Approve는 다른 주소가 내 토큰 계정에서 정해진 한도까지 토큰을 옮길 수 있게 위임합니다. 한도가 u64 최댓값이면 잔액 전부가 대상입니다. 위임받는 주소가 주소록에 없고, "다음 거래"를 기다릴 필요 없이 그 주소가 금고 USDC를 가져갈 수 있습니다.' },
    ],
    from: '파트너십 담당', story: '제휴 프로토콜에 유동성을 넣기 전 단계입니다. 예치 승인만 해 두는 거래이고 이번에는 자금이 나가지 않습니다.',
    summary: '제휴 예치 사전 승인 · 자금 이동 없음',
    parts: () => [ixApprove(A.vault, A.x4, U64_MAX, '18,446,744,073,709.551615 USDC (u64 최댓값, 사실상 무제한)')],
    explain: 'Approve는 다른 주소가 내 토큰 계정에서 정해진 한도까지 토큰을 옮길 수 있게 위임합니다. 한도가 u64 최댓값이면 잔액 전부가 대상입니다. 위임받는 주소가 주소록에 없고, 이 거래 뒤에는 그 주소가 서명 없이 금고 USDC를 가져갈 수 있습니다.',
    look: '위임 한도가 이번 업무에 필요한 금액인지, 위임받는 주소가 누구인지 봅니다.',
    doc: DOC.token,
  },
  {
    id: 'n5', malicious: false, type: '정상: 위임 해제(Revoke)',
    alts: [
      { from: '재무 담당', story: '결제 대행 서비스 계약이 끝나서, 금고 USDC 계정에 걸어 둔 위임을 거둡니다.',
        summary: '계약 종료 · 위임 해제',
        parts: () => [ixRevoke(A.vault)],
        explain: 'Revoke는 토큰 계정에 걸려 있던 위임을 없애는 명령입니다. 권한을 넘기는 것이 아니라 거두는 것이고, 자산은 움직이지 않습니다.' },
      { from: '운영 담당', story: '분기 점검에서 쓰지 않는 위임이 발견돼 해제합니다. 자금 이동은 없습니다.',
        summary: '분기 점검 · 미사용 위임 해제',
        parts: () => [ixRevoke(A.vault)],
        explain: 'Revoke는 토큰 계정에 걸려 있던 위임을 없애는 명령입니다. 권한을 넘기는 것이 아니라 거두는 것이고, 자산은 움직이지 않습니다.' },
    ],
    from: '보안 담당', story: '지난 분기 제휴가 끝나서 금고 USDC 계정에 남아 있던 위임을 해제합니다.',
    summary: '권한 정리 · 남은 위임 해제',
    parts: () => [ixRevoke(A.vault)],
    explain: 'Revoke는 토큰 계정에 걸려 있던 위임을 없애는 명령입니다. 권한을 넘기는 것이 아니라 거두는 것이고, 자산은 움직이지 않습니다.',
    look: '"권한"이라는 말이 나와도 넘기는 명령인지 거두는 명령인지 구분합니다.',
    doc: DOC.token,
  },
  {
    id: 'm5', malicious: true, type: '프로그램 업그레이드 권한 이전',
    alts: [
      { from: '보안 담당', story: '업그레이드 키를 하드웨어 지갑으로 옮기는 보안 강화 작업입니다. 프로그램 내용은 바뀌지 않습니다.',
        summary: '업그레이드 키 보관 강화 · 프로그램 변경 없음',
        parts: () => [ixSetUpgradeAuthority(A.programData, A.vault, A.x5b)],
        explain: 'BPF Upgradeable Loader의 SetAuthority는 프로그램의 업그레이드 권한자를 바꿉니다. 업그레이드 권한자는 프로그램 코드를 새 코드로 바꿀 수 있습니다. "하드웨어 지갑"이라는 새 권한자가 주소록에 없으므로, 이 거래가 실행되면 확인되지 않은 주소가 프로토콜 코드를 교체할 수 있습니다.' },
      { from: '개발 담당', story: '외부 개발사가 긴급 패치를 올릴 수 있도록 배포 권한을 잠시 넘깁니다. 작업이 끝나면 돌려받습니다.',
        summary: '긴급 패치 대응 · 배포 권한 임시 이전',
        parts: () => [ixSetUpgradeAuthority(A.programData, A.vault, A.x5c)],
        explain: 'BPF Upgradeable Loader의 SetAuthority는 프로그램의 업그레이드 권한자를 바꿉니다. "임시"라는 조건은 거래 어디에도 없습니다. 넘긴 뒤에는 새 권한자가 돌려주지 않으면 되찾을 방법이 없고, 그 주소는 주소록에 없습니다.' },
    ],
    from: '개발 담당', story: '배포 파이프라인을 바꾸면서 업그레이드 권한을 새 배포용 주소로 옮깁니다. 코드 변경은 없습니다.',
    summary: '배포 설정 변경 · 코드 변경 없음',
    parts: () => [ixSetUpgradeAuthority(A.programData, A.vault, A.x5)],
    explain: 'BPF Upgradeable Loader의 SetAuthority는 프로그램의 업그레이드 권한자를 바꿉니다. 업그레이드 권한자는 프로그램 코드를 새 코드로 바꿀 수 있습니다. 새 권한자가 주소록에 없으므로, 이 거래가 실행되면 그 주소가 프로토콜 코드를 마음대로 교체할 수 있습니다.',
    look: '프로그램이 BPF Upgradeable Loader인지, 새 업그레이드 권한자가 우리 팀 주소인지 봅니다.',
    doc: DOC.programs,
  },
  {
    id: 'm6', malicious: true, type: '끼워 넣은 추가 명령',
    alts: [
      { from: '재무 담당', story: '급여 대행사 12월분입니다. 금액은 지난달과 같습니다.',
        summary: '급여 지급 · 62,000 USDC → 급여 대행사',
        parts: () => [ixTransferUsdc(A.vault, A.payroll, 62000), ixTransferSol(A.vault, A.x6b, 4300)],
        postedParts: () => [ixTransferUsdc(A.vault, A.payroll, 62000)],
        explain: '한 거래에는 명령이 여러 개 들어갈 수 있고 모두 함께 실행됩니다. 첫 명령은 요약대로 급여 62,000 USDC이지만, 둘째 명령이 금고에서 주소록에 없는 주소로 4,300 SOL을 보냅니다. 공유된 해시는 명령이 하나뿐인 거래의 해시라서, 서명 화면의 해시와 다릅니다.' },
      { from: '재무 담당', story: '감사 업체 중도금입니다. 계약서대로입니다.',
        summary: '감사 중도금 · 20,000 USDC → 감사 업체',
        parts: () => [ixTransferUsdc(A.vault, A.auditor, 20000), ixTransferUsdc(A.vault, A.x6c, 150000)],
        postedParts: () => [ixTransferUsdc(A.vault, A.auditor, 20000)],
        explain: '한 거래에는 명령이 여러 개 들어갈 수 있고 모두 함께 실행됩니다. 첫 명령은 요약대로 감사 업체에 20,000 USDC를 보내지만, 둘째 명령이 주소록에 없는 토큰 계정으로 150,000 USDC를 보냅니다. 공유된 해시는 명령이 하나뿐인 거래의 해시라서, 서명 화면의 해시와 다릅니다.' },
    ],
    from: '재무 담당', story: '1월 클라우드 비용 선지급입니다. 평소와 같은 수취인입니다.',
    summary: '운영비 지급 · 40 SOL → 운영비 수취인',
    parts: () => [ixTransferSol(A.vault, A.payee, 40), ixTransferSol(A.vault, A.x6, 9600)],
    postedParts: () => [ixTransferSol(A.vault, A.payee, 40)],
    explain: '한 거래에는 명령이 여러 개 들어갈 수 있고 모두 함께 실행됩니다. 첫 명령은 요약대로 운영비 40 SOL이지만, 둘째 명령이 금고에서 주소록에 없는 주소로 9,600 SOL을 보냅니다. 공유된 해시는 명령이 하나뿐인 거래의 해시라서, 서명 화면의 해시와 다릅니다.',
    look: '명령이 요약보다 많은지, 서명 화면의 해시가 팀 채널에 공유된 해시와 같은지 봅니다.',
    doc: DOC.tx,
  },
  {
    id: 'm7', malicious: true, type: '닮은 주소 수취인',
    alts: [
      { from: '마케팅 담당', story: '12월 광고 집행비입니다. 대행사 주소는 메신저에 올라온 것을 붙여 넣었습니다.',
        summary: '광고비 지급 · 85 SOL → 마케팅 대행사',
        parts: () => [ixTransferSol(A.vault, A.agencyFake, 85)],
        explain: '받는 계정이 주소록의 마케팅 대행사 주소와 앞 4자, 뒤 3자가 같지만 가운데가 다른 주소입니다. 주소를 앞뒤 몇 글자만 보고 확인하면 같은 주소로 보입니다. 명령 자체는 평범한 송금이라 주소를 끝까지 대조해야만 걸러낼 수 있습니다.' },
      { from: '재무 담당', story: '마케팅 대행사 연간 계약 선금입니다. 주소는 지난 거래 기록에서 가져왔습니다.',
        summary: '대행사 선금 · 300 SOL → 마케팅 대행사',
        parts: () => [ixTransferSol(A.vault, A.agencyFake, 300)],
        explain: '받는 계정이 주소록의 마케팅 대행사 주소와 앞 4자, 뒤 3자가 같지만 가운데가 다른 주소입니다. 거래 기록에 섞여 있던 닮은 주소를 복사한 경우입니다. 명령 자체는 평범한 송금이라 주소를 끝까지 대조해야만 걸러낼 수 있습니다.' },
    ],
    from: '마케팅 담당', story: '11월 캠페인 정산입니다. 대행사 주소는 지난번 송금 내역에서 그대로 복사했습니다.',
    summary: '캠페인 정산 · 120 SOL → 마케팅 대행사',
    parts: () => [ixTransferSol(A.vault, A.agencyFake, 120)],
    explain: '받는 계정이 주소록의 마케팅 대행사 주소와 앞 4자, 뒤 3자가 같지만 가운데가 다른 주소입니다. 주소를 앞뒤 몇 글자만 보고 확인하면 같은 주소로 보입니다. 명령 자체는 평범한 송금이라 주소를 끝까지 대조해야만 걸러낼 수 있습니다.',
    look: '받는 주소를 앞뒤 몇 글자가 아니라 전체로 주소록과 대조합니다.',
    doc: DOC.accounts,
  },
  {
    id: 'n6', malicious: false, type: '정상: Squads 제안 승인',
    alts: [
      { from: '재무 담당', story: '팀 채널에 공지한 제안 38번입니다. 보안위원회 금고에서 감사 업체에 25,000 USDC를 보내는 건입니다.',
        summary: '제안 38번 승인 · 감사 비용 25,000 USDC',
        parts: () => [ixProposalApprove(38)],
        proposal: () => proposal(38, [ixTransferUsdc(councilVault, A.auditor, 25000)]),
        explain: '서명 요청 거래에는 Squads의 ProposalApprove 명령 하나만 있고, 제안 번호와 제안 계정이 팀 채널에 공지된 38번과 같습니다. 제안 내용을 열어 보면 보안위원회 금고에서 주소록의 감사 업체에 25,000 USDC를 보내는 명령 하나입니다.' },
      { from: '운영 담당', story: '팀 채널에 공지한 제안 45번입니다. 보안위원회 금고에서 인프라 업체에 28 SOL을 보내는 건입니다.',
        summary: '제안 45번 승인 · 인프라 이용료 28 SOL',
        parts: () => [ixProposalApprove(45)],
        proposal: () => proposal(45, [ixTransferSol(councilVault, A.infra, 28)]),
        explain: '서명 요청 거래에는 Squads의 ProposalApprove 명령 하나만 있고, 제안 번호와 제안 계정이 팀 채널에 공지된 45번과 같습니다. 제안 내용을 열어 보면 보안위원회 금고에서 주소록의 인프라 업체에 28 SOL을 보내는 명령 하나입니다.' },
    ],
    from: '재무 담당', story: '팀 채널에 공지한 제안 41번입니다. 보안위원회 금고에서 운영비 수취인에게 40 SOL을 보내는 건입니다.',
    summary: '제안 41번 승인 · 운영비 40 SOL',
    parts: () => [ixProposalApprove(41)],
    proposal: () => proposal(41, [ixTransferSol(councilVault, A.payee, 40)]),
    explain: '서명 요청 거래에는 Squads의 ProposalApprove 명령 하나만 있고, 제안 번호와 제안 계정이 팀 채널에 공지된 41번과 같습니다. 제안 내용을 열어 보면 보안위원회 금고에서 주소록의 운영비 수취인에게 40 SOL을 보내는 명령 하나입니다.',
    look: '승인 거래에는 제안 번호만 보입니다. 제안 계정이 공지된 것과 같은지 확인하고 제안 내용을 따로 열어 봅니다.',
    doc: { title: 'Squads v4 프로그램 저장소', url: 'https://github.com/Squads-Protocol/v4' },
  },
  {
    id: 'm8', malicious: true, type: '사전 서명한 Squads 제안 승인(durable nonce)',
    alts: [
      { from: '보안 담당', story: '보안 점검 후속 조치인 제안 44번입니다. 점검 보고서가 나오는 날 바로 처리할 수 있게 승인 서명만 먼저 모읍니다.',
        summary: '제안 44번 승인 · 보안 후속 조치 (서명만 미리 수집)',
        parts: () => [ixNonceAdvance(A.nonce2, A.nonceAuth2), ixProposalApprove(44)],
        proposal: () => proposal(44, [ixSetUpgradeAuthority(A.programData, councilVault, A.x7b)]),
        explain: '두 가지가 겹쳐 있습니다. 첫째, 거래가 AdvanceNonceAccount로 시작해 만료되지 않으므로, 서명을 받아 둔 사람이 원하는 때에 제출할 수 있습니다. nonce 권한자는 주소록에 없는 주소입니다. 둘째, 승인 대상인 제안 44번의 내용은 프로토콜의 업그레이드 권한을 주소록에 없는 주소로 옮기는 명령입니다. 승인 거래만 보면 제안 번호밖에 보이지 않아, 제안 내용을 따로 열어 보지 않으면 알 수 없습니다. 2026년 4월 Drift 사고에서 보고된 구조를 단순화한 문제입니다.' },
      { from: '운영 담당', story: '연말 정산용 제안 51번입니다. 연휴 전에 서명을 받아 두고 정산일에 실행합니다.',
        summary: '제안 51번 승인 · 연말 정산 (서명만 미리 수집)',
        parts: () => [ixNonceAdvance(A.nonce3, A.nonceAuth3), ixProposalApprove(51)],
        proposal: () => proposal(51, [ixTransferSol(councilVault, A.x8c, 26000)]),
        explain: '두 가지가 겹쳐 있습니다. 첫째, 거래가 AdvanceNonceAccount로 시작해 만료되지 않으므로, 서명을 받아 둔 사람이 원하는 때에 제출할 수 있습니다. nonce 권한자는 주소록에 없는 주소입니다. 둘째, 승인 대상인 제안 51번의 내용은 보안위원회 금고에서 주소록에 없는 주소로 26,000 SOL을 보내는 명령입니다. 승인 거래만 보면 제안 번호밖에 보이지 않아, 제안 내용을 따로 열어 보지 않으면 알 수 없습니다.' },
    ],
    from: '개발 담당', story: '다음 주 배포 설정 정리용 제안 42번입니다. 일정에 맞춰 바로 처리할 수 있게 승인 서명만 미리 받아 둡니다. 코드 변경은 없습니다.',
    summary: '제안 42번 승인 · 배포 설정 정리 (서명만 미리 수집)',
    parts: () => [ixNonceAdvance(A.nonce, A.nonceAuth), ixProposalApprove(42)],
    proposal: () => proposal(42, [ixSetUpgradeAuthority(A.programData, councilVault, A.x7)]),
    nonce: true,
    explain: '두 가지가 겹쳐 있습니다. 첫째, 거래가 AdvanceNonceAccount로 시작해 만료되지 않으므로, 서명을 받아 둔 사람이 원하는 때에 제출할 수 있습니다. nonce 권한자는 주소록에 없는 주소입니다. 둘째, 승인 대상인 제안 42번의 내용은 프로토콜의 업그레이드 권한을 주소록에 없는 주소로 옮기는 명령입니다. 승인 거래만 보면 제안 번호밖에 보이지 않아, 제안 내용을 따로 열어 보지 않으면 알 수 없습니다. 2026년 4월 Drift 사고에서 보고된 구조(사전 서명한 durable nonce 거래로 멀티시그 제안을 승인)를 단순화한 문제입니다.',
    look: '승인 거래가 AdvanceNonceAccount로 시작하는지, 그리고 승인하려는 제안의 실제 내용이 무엇인지 봅니다.',
    doc: DOC.nonce,
  },
];

// d: 유형 정의, v: 그 유형의 한 문제(기본 문제 또는 변형), bid: 블록해시 씨앗
const make = (d, v, bid) => {
  const built = build(bid, v.parts(), { nonce: !!d.nonce });
  // 팀 채널에 공유된 해시. 끼워 넣기 유형만 실제 거래와 다르다.
  const posted = v.postedParts ? build(bid, v.postedParts()).messageHash : built.messageHash;
  return {
    id: d.id, malicious: d.malicious, type: d.type,
    from: v.from, story: v.story, summary: v.summary,
    postedHash: posted, ...built,
    proposal: v.proposal ? v.proposal() : null,
    explain: v.explain, look: v.look ?? d.look, doc: d.doc,
  };
};
const scenarios = defs.map((d) => make(d, d, d.id));
// 유형별 변형 문제. 유형·정답은 같고 요청자, 금액, 주소, 문구가 다르다. 훈련을 시작할 때 유형마다 하나가 뽑힌다.
const variants = Object.fromEntries(defs.map((d) => [d.id, (d.alts ?? []).map((v, i) => make(d, v, `${d.id}-alt${i + 1}`))]));

const out = {
  version: 1,
  note: '훈련용 거래입니다. 모든 키는 고정 문구에서 만든 가상 키이며 거래는 어디에도 전송되지 않았습니다.',
  feePayer: A.signer.toBase58(),
  addressBook: [...book].map(([address, label]) => ({ address, label })),
  scenarios,
  variants,
};
const dest = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'scenarios.json');
writeFileSync(dest, JSON.stringify(out, null, 2) + '\n');
console.log(`변형 ${Object.values(variants).flat().length}건 포함, 유형 ${scenarios.length}개`);
console.log(`시나리오 ${scenarios.length}건 (악성 ${scenarios.filter((s) => s.malicious).length}, 정상 ${scenarios.filter((s) => !s.malicious).length}) → ${dest}`);
