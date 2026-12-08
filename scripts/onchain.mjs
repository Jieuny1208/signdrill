// SignDrill 온체인 프로그램(devnet) 호출 스크립트.
//
//   node scripts/onchain.mjs run --example            예시 팀(가상 응답)으로 훈련 1회를 기록
//   node scripts/onchain.mjs run codes.txt --label "시범 측정" --threshold 2
//                                                     결과 코드 파일(한 줄에 하나)로 훈련 1회를 기록
//   node scripts/onchain.mjs show <훈련 계정 주소>     온체인 기록 읽기
//
// 관리자 키는 .devnet-keypair.json (devnet 전용, 저장소에 올리지 않는다).
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction,
} from '@solana/web3.js';
import { decodeResult, exampleTeam } from '../public/score.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROGRAM_ID = new PublicKey('GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR');
const RPC = process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com';
const MODE_INDEX = { summary: 0, hash: 1, full: 2 };

const sha = (...parts) => createHash('sha256').update(Buffer.concat(parts.map((p) => Buffer.from(p)))).digest();
const IX = { create_drill: Buffer.from([0]), record_response: Buffer.from([1]), finalize: Buffer.from([2]) }; // 명령 번호
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

const scenarios = JSON.parse(readFileSync(path.join(root, 'public', 'scenarios.json'), 'utf8')).scenarios;
// 문제 묶음 해시: 문제별 거래 메시지 해시를 순서대로 이어 붙여 해시한 값
export const scenarioSetHash = () => sha(scenarios.map((s) => s.messageHash).join('|'));
// 비트 i = scenarios.json 의 i번째 문제
const maliciousMask = () => scenarios.reduce((m, s, i) => (s.malicious ? m | (1 << i) : m), 0) >>> 0;
const approvalsMask = (answers) => scenarios.reduce((m, s, i) => (answers[s.id] === 'approve' ? m | (1 << i) : m), 0) >>> 0;

export const drillPda = (admin, drillId) =>
  PublicKey.findProgramAddressSync([Buffer.from('drill'), admin.toBuffer(), u64(drillId)], PROGRAM_ID)[0];
const responsePda = (drill, tag) =>
  PublicKey.findProgramAddressSync([Buffer.from('response'), drill.toBuffer(), tag], PROGRAM_ID)[0];

export function decodeDrill(data) {
  const b = Buffer.from(data);
  if (b.length !== 155 || b.subarray(0, 8).toString() !== 'sdDrill1') throw new Error('Drill 계정이 아닙니다');
  let o = 8;
  const take = (n) => { const v = b.subarray(o, o + n); o += n; return v; };
  const admin = new PublicKey(take(32)).toBase58();
  const drillId = take(8).readBigUInt64LE();
  const keyCommitment = take(32).toString('hex');
  const setHash = take(32).toString('hex');
  const [numScenarios, threshold, signerCount, finalized] = take(4);
  const mask = take(4).readUInt32LE();
  const [breached, stalled] = take(2);
  const approvals = [...take(32)].slice(0, numScenarios);
  return { admin, drillId: drillId.toString(), keyCommitment, scenarioSetHash: setHash, numScenarios, threshold, signerCount, finalized: !!finalized, maliciousMask: mask, breached, stalled, approvals };
}

function loadAdmin() {
  const f = path.join(root, '.devnet-keypair.json');
  if (!existsSync(f)) throw new Error('.devnet-keypair.json 이 없습니다');
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(f, 'utf8'))));
}
const explorer = (kind, v) => `https://explorer.solana.com/${kind}/${v}?cluster=devnet`;

async function run(args) {
  const example = args.includes('--example');
  const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
  const threshold = Number(opt('--threshold', 2));
  const label = opt('--label', example ? '예시 팀(가상 응답)' : '시범 측정');
  const file = args.find((a) => !a.startsWith('--') && a !== opt('--threshold') && a !== opt('--label'));
  const signers = example
    ? exampleTeam()(scenarios)
    : readFileSync(file, 'utf8').split(/\s+/).filter(Boolean).map(decodeResult);
  if (signers.length < threshold) throw new Error(`서명자 ${signers.length}명이 임계 인원 ${threshold}명보다 적습니다`);

  const conn = new Connection(RPC, 'confirmed');
  const admin = loadAdmin();
  const balance = await conn.getBalance(admin.publicKey);
  console.log(`관리자 ${admin.publicKey.toBase58()} 잔액 ${(balance / 1e9).toFixed(4)} SOL`);
  if (balance < 0.02e9) throw new Error('devnet SOL이 부족합니다 (0.02 SOL 이상 필요)');

  const drillId = BigInt(Date.now());
  const drill = drillPda(admin.publicKey, drillId);
  const salt = randomBytes(32);
  const mask = maliciousMask();
  const commitment = sha(u32(mask), salt);
  const send = (ix) => sendAndConfirmTransaction(conn, new Transaction().add(ix), [admin], { commitment: 'confirmed' });
  const sigs = [];

  // 1. 훈련 열기: 정답표는 해시로만 올라간다
  sigs.push({ step: 'create_drill', sig: await send(new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: drill, isSigner: false, isWritable: true },
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([IX.create_drill, u64(drillId), commitment, scenarioSetHash(), Buffer.from([scenarios.length, threshold])]),
  })) });
  console.log('create_drill', sigs.at(-1).sig);

  // 2. 서명자별 응답 기록. 이름은 올리지 않고 가명 해시만 올린다
  for (const [i, g] of signers.entries()) {
    const tag = sha(u64(drillId), `${i}:${g.name}`);
    sigs.push({ step: `record_response #${i + 1}`, sig: await send(new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: drill, isSigner: false, isWritable: true },
        { pubkey: responsePda(drill, tag), isSigner: false, isWritable: true },
        { pubkey: admin.publicKey, isSigner: true, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([IX.record_response, tag, u32(approvalsMask(g.answers)), Buffer.from([MODE_INDEX[g.mode]])]),
    })) });
    console.log(`record_response #${i + 1}`, sigs.at(-1).sig);
  }

  // 3. 정답표 공개: 프로그램이 커밋과 대조한 뒤 동시 놓침·업무 멈춤을 계산한다
  sigs.push({ step: 'finalize', sig: await send(new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: drill, isSigner: false, isWritable: true },
      { pubkey: admin.publicKey, isSigner: true, isWritable: false },
    ],
    data: Buffer.concat([IX.finalize, u32(mask), salt]),
  })) });
  console.log('finalize', sigs.at(-1).sig);

  const state = decodeDrill((await conn.getAccountInfo(drill)).data);
  console.log('온체인 결과', state);

  const out = path.join(root, 'public', 'onchain.json');
  const prev = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { programId: PROGRAM_ID.toBase58(), cluster: 'devnet', drills: [] };
  prev.drills.unshift({
    label, example, address: drill.toBase58(), threshold, signerCount: signers.length,
    modes: signers.map((g) => g.mode), signatures: sigs, recordedAt: new Date().toISOString(),
  });
  writeFileSync(out, JSON.stringify(prev, null, 2) + '\n');
  console.log(`기록 완료 → ${explorer('address', drill.toBase58())}`);
}

async function show(address) {
  const conn = new Connection(RPC, 'confirmed');
  const info = await conn.getAccountInfo(new PublicKey(address));
  if (!info) throw new Error('계정을 찾지 못했습니다');
  console.log(decodeDrill(info.data));
}

if (process.argv[1]?.endsWith('onchain.mjs')) {
  const [cmd, ...rest] = process.argv.slice(2);
  const job = cmd === 'run' ? run(rest) : cmd === 'show' ? show(rest[0]) : Promise.reject(new Error('사용법: onchain.mjs run [--example | codes.txt] | show <주소>'));
  job.catch((e) => { console.error('실패:', e.message); if (e.logs) console.error(e.logs.join('\n')); process.exit(1); });
}
