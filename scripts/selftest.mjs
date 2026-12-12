// devnet에서 "서명자 직접 제출" 흐름을 처음부터 끝까지 돌려 본다.
//   node scripts/selftest.mjs
// 확인하는 것: (1) 서명자 서명이 없으면 거부, (2) 같은 키의 두 번째 제출 거부, (3) 남의 키 자리에 대신 내기 거부,
//             (4) 틀린 정답표 공개 거부, (5) 체인이 계산한 값이 브라우저 채점(score.js)과 같음, (6) 마감 뒤 제출 거부
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction, sendAndConfirmTransaction } from '@solana/web3.js';
import { scoreTeam } from '../public/score.js';
import { PROGRAM_ID, drillPda, decodeDrill, scenarioSetHash } from './onchain.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const scenarios = JSON.parse(readFileSync(path.join(root, 'public', 'scenarios.json'), 'utf8')).scenarios;
const conn = new Connection(process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com', 'confirmed');
const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.join(root, '.devnet-keypair.json'), 'utf8'))));
const sha = (...p) => createHash('sha256').update(Buffer.concat(p.map((x) => Buffer.from(x)))).digest();
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const send = (ix, signers) => sendAndConfirmTransaction(conn, new Transaction().add(ix), [payer, ...signers], { commitment: 'confirmed' });
const rejects = async (label, p) => { let failed = false; try { await p; } catch { failed = true; } assert.ok(failed, `${label}: 거부되어야 하는데 통과함`); console.log(`  거부 확인: ${label}`); };

const admin = Keypair.generate();
const drillId = BigInt(Date.now());
const drill = drillPda(admin.publicKey, drillId);
const salt = randomBytes(32);
const malMask = scenarios.reduce((m, s, i) => (s.malicious ? m | (1 << i) : m), 0) >>> 0;
const threshold = 2;
const responsePda = (k) => PublicKey.findProgramAddressSync([Buffer.from('response'), drill.toBuffer(), k.toBuffer()], PROGRAM_ID)[0];
const submitIx = (signerKey, pdaKey, mask, signerSigns = true) => new TransactionInstruction({ programId: PROGRAM_ID, keys: [
  { pubkey: drill, isSigner: false, isWritable: true },
  { pubkey: responsePda(pdaKey), isSigner: false, isWritable: true },
  { pubkey: signerKey, isSigner: signerSigns, isWritable: false },
  { pubkey: payer.publicKey, isSigner: true, isWritable: true },
  { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
], data: Buffer.concat([Buffer.from([3]), u32(mask), Buffer.from([2])]) });
const finalizeIx = (mask) => new TransactionInstruction({ programId: PROGRAM_ID, keys: [
  { pubkey: drill, isSigner: false, isWritable: true }, { pubkey: admin.publicKey, isSigner: true, isWritable: false },
], data: Buffer.concat([Buffer.from([2]), u32(mask), salt]) });

console.log('훈련 열기');
await sendAndConfirmTransaction(conn, new Transaction().add(
  SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: admin.publicKey, lamports: 2_100_000 }),
  new TransactionInstruction({ programId: PROGRAM_ID, keys: [
    { pubkey: drill, isSigner: false, isWritable: true }, { pubkey: admin.publicKey, isSigner: true, isWritable: true },
    { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
  ], data: Buffer.concat([Buffer.from([0]), u64(drillId), sha(u32(malMask), salt), scenarioSetHash(), Buffer.from([scenarios.length, threshold])]) }),
), [payer, admin], { commitment: 'confirmed' });

// 세 서명자: 한 명은 전부 맞히고, 두 명은 앞쪽 악성 요청 일부를 승인한다
const benign = (~malMask) & ((1 << scenarios.length) - 1);
const malBits = scenarios.map((s, i) => (s.malicious ? i : -1)).filter((i) => i >= 0);
const masks = [benign, benign | (1 << malBits[0]) | (1 << malBits[1]), (benign | (1 << malBits[0])) & ~(1 << scenarios.findIndex((s) => !s.malicious))].map((m) => m >>> 0);
const signers = masks.map(() => Keypair.generate());

await rejects('서명자 서명 없이 제출', send(submitIx(signers[0].publicKey, signers[0].publicKey, masks[0], false), []));
await rejects('남의 키 자리에 대신 제출', send(submitIx(payer.publicKey, signers[0].publicKey, masks[0]), []));
for (const [i, k] of signers.entries()) { await send(submitIx(k.publicKey, k.publicKey, masks[i]), [k]); console.log(`  서명자 ${i + 1} 제출`); }
await rejects('같은 키로 두 번째 제출', send(submitIx(signers[0].publicKey, signers[0].publicKey, masks[1]), [signers[0]]));
await rejects('틀린 정답표로 마감', send(finalizeIx(malMask ^ 1), [admin]));
await send(finalizeIx(malMask), [admin]);
await rejects('마감 뒤 제출', (async () => { const k = Keypair.generate(); await send(submitIx(k.publicKey, k.publicKey, masks[0]), [k]); })());

const state = decodeDrill((await conn.getAccountInfo(drill)).data);
const answers = (mask) => Object.fromEntries(scenarios.map((s, i) => [s.id, (mask >>> i) & 1 ? 'approve' : 'reject']));
const js = scoreTeam(scenarios, masks.map((m, i) => ({ name: `s${i}`, mode: 'full', answers: answers(m) })), threshold);
assert.equal(state.signerCount, 3); assert.equal(state.finalized, true);
assert.equal(state.breached, js.breachedCount); assert.equal(state.stalled, js.stalledCount);
assert.deepEqual(state.approvals, js.perScenario.map((p) => p.approvals));
console.log(`통과: 체인 계산(동시 놓침 ${state.breached}, 업무 멈춤 ${state.stalled})이 브라우저 채점과 같음`);
console.log(`훈련 계정 https://explorer.solana.com/address/${drill.toBase58()}?cluster=devnet`);
