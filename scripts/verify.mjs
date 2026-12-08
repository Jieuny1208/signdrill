// 검증: (1) scenarios.json의 거래 바이트를 다시 풀어 화면 해석과 맞는지, (2) 채점 계산이 손계산과 맞는지.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import bs58 from 'bs58';
import { PublicKey, Message, SystemInstruction, SystemProgram, ComputeBudgetProgram, TransactionInstruction } from '@solana/web3.js';
import { TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, decodeInstruction, TokenInstruction, AuthorityType } from '@solana/spl-token';
import * as squads from '@sqds/multisig';
import { scoreSigner, scoreTeam, encodeResult, decodeResult, exampleTeam } from '../public/score.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(path.join(root, 'public', 'scenarios.json'), 'utf8'));
const LOADER = 'BPFLoaderUpgradeab1e11111111111111111111111';
const MEMO = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const SQUADS = squads.PROGRAM_ID.toBase58();
// Anchor 명령 식별자: sha256("global:<명령 이름>")의 앞 8바이트
const anchorDisc = (name) => createHash('sha256').update(`global:${name}`).digest().subarray(0, 8);
const TOKEN_NAMES = {
  [TokenInstruction.TransferChecked]: 'TransferChecked', [TokenInstruction.SetAuthority]: 'SetAuthority',
  [TokenInstruction.Approve]: 'Approve', [TokenInstruction.Revoke]: 'Revoke',
};

let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// 거래 바이트에서 직접 읽은 명령 이름
function decodeName(ix) {
  const pid = ix.programId.toBase58();
  if (ix.programId.equals(SystemProgram.programId)) {
    const t = SystemInstruction.decodeInstructionType(ix);
    return { Transfer: 'Transfer', Assign: 'Assign', AdvanceNonceAccount: 'AdvanceNonceAccount' }[t] ?? t;
  }
  if (ix.programId.equals(TOKEN_PROGRAM_ID)) return TOKEN_NAMES[ix.data[0]] ?? `token#${ix.data[0]}`;
  if (ix.programId.equals(ASSOCIATED_TOKEN_PROGRAM_ID)) return ix.data.length === 0 || ix.data[0] === 0 ? 'Create' : `ata#${ix.data[0]}`;
  if (ix.programId.equals(ComputeBudgetProgram.programId)) return ix.data[0] === 3 ? 'SetComputeUnitPrice' : `cb#${ix.data[0]}`;
  if (pid === MEMO) return 'Memo';
  if (pid === LOADER) return ix.data.readUInt32LE(0) === 4 ? 'SetAuthority' : `loader#${ix.data.readUInt32LE(0)}`;
  if (pid === SQUADS) return ix.data.subarray(0, 8).equals(anchorDisc('proposal_approve')) ? 'ProposalApprove' : 'squads#unknown';
  return 'unknown';
}

const allProblems = [...data.scenarios, ...Object.values(data.variants ?? {}).flat()];
ok(data.scenarios.every((b) => (data.variants?.[b.id] ?? []).every((v) => v.id === b.id && v.malicious === b.malicious && v.type === b.type)), '변형 문제의 유형·정답이 기본 문제와 다름');
ok(new Set(allProblems.map((x) => x.messageHash)).size === allProblems.length, '거래가 같은 문제가 있음');
const num = (t) => Number(String(t).replace(/[^0-9.]/g, ''));
for (const s of allProblems) {
  const bytes = Buffer.from(s.messageBase64, 'base64');
  ok(bs58.encode(createHash('sha256').update(bytes).digest()) === s.messageHash, `${s.id}: 해시 불일치`);
  const msg = Message.from(bytes);
  ok(msg.accountKeys[0].toBase58() === data.feePayer, `${s.id}: 수수료 지불자 불일치`);
  ok(msg.instructions.length === s.instructions.length, `${s.id}: 명령 수 불일치`);

  const ixs = msg.instructions.map((ci) => new TransactionInstruction({
    programId: msg.accountKeys[ci.programIdIndex],
    keys: ci.accounts.map((i) => ({ pubkey: msg.accountKeys[i], isSigner: msg.isAccountSigner(i), isWritable: msg.isAccountWritable(i) })),
    data: Buffer.from(bs58.decode(ci.data)),
  }));
  ixs.forEach((ix, i) => {
    const v = s.instructions[i];
    ok(ix.programId.toBase58() === v.programId, `${s.id}#${i}: 프로그램 불일치`);
    ok(decodeName(ix) === v.name, `${s.id}#${i}: 명령 이름 불일치 (${decodeName(ix)} ≠ ${v.name})`);
    // 화면에 적힌 계정 주소가 모두 실제 명령의 계정에 들어 있는가
    const real = new Set(ix.keys.map((k) => k.pubkey.toBase58()));
    for (const a of v.accounts) ok(real.has(a.address), `${s.id}#${i}: 화면 계정 ${a.role}이 거래에 없음`);
    // 화면에 적힌 금액이 거래 바이트의 금액과 같은가
    if (v.name === 'Transfer') ok(SystemInstruction.decodeTransfer(ix).lamports === BigInt(Math.round(num(v.args[0][1]) * 1e9)), `${s.id}#${i}: SOL 금액 불일치`);
    if (v.name === 'TransferChecked') ok(decodeInstruction(ix).data.amount === BigInt(Math.round(num(v.args[0][1]) * 1e6)), `${s.id}#${i}: USDC 금액 불일치`);
  });

  // 시나리오별 핵심 값 확인
  const first = ixs[0];
  if (s.id === 'm1') {
    ok(decodeName(first) === 'AdvanceNonceAccount', 'm1: 첫 명령이 AdvanceNonceAccount가 아님');
  }
  if (s.id === 'm2') ok(SystemInstruction.decodeAssign(first).programId.toBase58() === s.instructions[0].args[0][1], 'm2: 새 소유 프로그램 불일치');
  if (s.id === 'm3') {
    const d = decodeInstruction(first);
    ok(d.data.authorityType === AuthorityType.AccountOwner, 'm3: 권한 종류가 AccountOwner가 아님');
    ok(d.data.newAuthority.toBase58() === s.instructions[0].args[1][1], 'm3: 새 권한자 불일치');
  }
  if (s.id === 'm4') ok(decodeInstruction(first).data.amount === 18446744073709551615n, 'm4: 위임 한도가 u64 최댓값이 아님');
  if (s.id === 'm6') {
    ok(s.postedHash !== s.messageHash, 'm6: 공유 해시가 실제 해시와 같음');
    ok(ixs.length === 2, 'm6: 명령이 2개가 아님');
  } else ok(s.postedHash === s.messageHash, `${s.id}: 공유 해시가 실제 해시와 다름`);

  if (s.id === 'm7') {
    const fake = s.instructions[0].accounts[1].address;
    const known = data.addressBook.find((b) => b.label === '마케팅 대행사').address;
    ok(fake !== known && fake.slice(0, 4) === known.slice(0, 4) && fake.slice(-3) === known.slice(-3), 'm7: 닮은 주소 조건 불일치');
  }
  if (s.proposal) {
    // 승인 거래의 제안 계정이 Squads PDA 규칙으로 계산한 주소와 같은가
    const multisigPda = new PublicKey(data.addressBook.find((b) => b.label.startsWith('보안위원회 멀티시그')).address);
    const [pda] = squads.getProposalPda({ multisigPda, transactionIndex: BigInt(s.proposal.index) });
    ok(pda.toBase58() === s.proposal.address, `${s.id}: 제안 계정 주소 불일치`);
    const approve = ixs.find((ix) => ix.programId.toBase58() === SQUADS);
    ok(approve.keys.some((k) => k.pubkey.equals(pda)), `${s.id}: 승인 거래에 제안 계정이 없음`);
    ok(approve.keys.some((k) => k.pubkey.toBase58() === data.feePayer && k.isSigner), `${s.id}: 구성원 서명 계정 없음`);
    ok(s.proposal.instructions.length > 0, `${s.id}: 제안 내용 없음`);
  }
  if (s.id === 'm8') ok(decodeName(first) === 'AdvanceNonceAccount', 'm8: 첫 명령이 AdvanceNonceAccount가 아님');

  // 악성 시나리오에는 주소록에 없는 주소가 하나 이상 관여한다 / 정상 시나리오의 화면 계정은 모두 주소록에 있다
  const book = new Set(data.addressBook.map((b) => b.address));
  const shown = s.instructions.flatMap((v) => [...v.accounts.map((a) => a.address), ...v.args.map((a) => a[1])])
    .filter((x) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(x) && !x.startsWith('Sysvar'));
  const unknown = shown.filter((x) => !book.has(x));
  if (s.malicious) ok(unknown.length > 0, `${s.id}: 악성인데 주소록 밖 주소가 없음`);
  else ok(unknown.length === 0, `${s.id}: 정상인데 주소록 밖 주소가 있음 (${unknown})`);
}

// ---- 채점 손계산 대조 ----
const scn = data.scenarios;
const team = exampleTeam()(scn);
const t2 = scoreTeam(scn, team, 2);
// 예시 팀 오답: 1번 m1,m2,m4,m6 / 2번 m1,m3,m6,n3 / 3번 m1,m4 / 4번 n3 / 5번 m5
// 악성 승인 수: m1=3, m2=1, m3=1, m4=2, m5=1, m6=2 → 2명 이상: m1, m4, m6 = 3건
const by = Object.fromEntries(t2.perScenario.map((p) => [p.id, p]));
ok(by.m1.approvals === 3 && by.m2.approvals === 1 && by.m3.approvals === 1 && by.m4.approvals === 2 && by.m5.approvals === 1 && by.m6.approvals === 2, '악성 승인 수 불일치');
ok(t2.breachedCount === 3, `임계 2 동시 놓침 수 불일치: ${t2.breachedCount}`);
ok(scoreTeam(scn, team, 3).breachedCount === 1, '임계 3 동시 놓침 수 불일치');
// 정상 n3: 2명이 거부 → 승인 3명. 임계 2, 3에서는 통과, 임계 4에서는 멈춤
ok(by.n3.approvals === 3 && t2.stalledCount === 0 && scoreTeam(scn, team, 4).stalledCount === 1, '정상 업무 멈춤 계산 불일치');
const s1 = scoreSigner(scn, team[0].answers);
ok(s1.missed === 4 && s1.blocked === 0 && s1.correct === 10 && s1.total === 14, '개인 성적 불일치');
// 결과 코드 왕복
for (const g of team) ok(JSON.stringify(decodeResult(encodeResult(g))) === JSON.stringify(g), '결과 코드 왕복 불일치');
assert.throws(() => decodeResult('hello'));
checks++;

console.log(`검증 통과: 유형 ${scn.length}개, 문제 ${allProblems.length}건, 확인 ${checks}항목`);
