// 빌드된 프로그램(.so)을 devnet에 배포한다. Solana CLI가 Windows용으로 제공되지 않아 직접 구현했다.
//   node scripts/deploy-program.mjs <signdrill.so>
// 지불·권한 키: .devnet-keypair.json / 프로그램 키: .program-keypair.json (둘 다 devnet 전용, 저장소에 올리지 않는다)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, sendAndConfirmTransaction, ComputeBudgetProgram,
} from '@solana/web3.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const RPC = process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com';
const load = (f) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.join(root, f), 'utf8'))));
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BUFFER_META = 37;      // UpgradeableLoaderState::Buffer 머리 크기
const PROGRAM_SIZE = 36;     // UpgradeableLoaderState::Program 크기
const PROGRAMDATA_META = 45; // UpgradeableLoaderState::ProgramData 머리 크기
const CHUNK = 900;

async function main() {
  const soPath = process.argv[2];
  if (!soPath) throw new Error('사용법: deploy-program.mjs <signdrill.so>');
  const elf = readFileSync(soPath);
  if (elf.readUInt32BE(0) !== 0x7f454c46) throw new Error('ELF 파일이 아닙니다: ' + soPath);
  const conn = new Connection(RPC, 'confirmed');
  const payer = load('.devnet-keypair.json');
  const program = load('.program-keypair.json');
  const buffer = Keypair.generate();
  const [programData] = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER);
  console.log(`프로그램 ${program.publicKey.toBase58()} · 크기 ${elf.length}바이트 · 지불자 ${payer.publicKey.toBase58()}`);

  const send = async (ixs, signers, tries = 6) => {
    for (let t = 1; ; t++) {
      try { return await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: 'confirmed' }); }
      catch (e) { if (t >= tries) throw e; console.log(`  재시도 ${t}: ${String(e.message).slice(0, 90)}`); await sleep(2500 * t); }
    }
  };

  if (await conn.getAccountInfo(program.publicKey)) throw new Error('이 프로그램 주소에는 이미 계정이 있습니다');
  const need = await conn.getMinimumBalanceForRentExemption(BUFFER_META + elf.length)
    + await conn.getMinimumBalanceForRentExemption(PROGRAM_SIZE) + 0.02e9;
  const have = await conn.getBalance(payer.publicKey);
  console.log(`필요 약 ${(need / 1e9).toFixed(3)} SOL · 보유 ${(have / 1e9).toFixed(3)} SOL`);
  if (have < need) throw new Error('devnet SOL이 부족합니다');

  // 1. 버퍼 계정 생성과 초기화
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buffer.publicKey,
      lamports: await conn.getMinimumBalanceForRentExemption(BUFFER_META + elf.length), space: BUFFER_META + elf.length, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: u32(0), keys: [
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: false },
    ] }),
  ], [payer, buffer]);
  console.log(`버퍼 ${buffer.publicKey.toBase58()} 생성`);

  // 2. 프로그램 바이트를 조각내어 버퍼에 쓰기
  const total = Math.ceil(elf.length / CHUNK);
  for (let i = 0; i < total; i++) {
    const part = elf.subarray(i * CHUNK, (i + 1) * CHUNK);
    await send([new TransactionInstruction({ programId: LOADER,
      data: Buffer.concat([u32(1), u32(i * CHUNK), u64(part.length), part]),
      keys: [
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ] })], [payer]);
    if ((i + 1) % 10 === 0 || i + 1 === total) console.log(`  쓰기 ${i + 1}/${total}`);
    await sleep(350);
  }

  // 3. 프로그램 계정 생성 + 배포
  const sig = await send([
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: program.publicKey,
      lamports: await conn.getMinimumBalanceForRentExemption(PROGRAM_SIZE), space: PROGRAM_SIZE, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: Buffer.concat([u32(2), u64(elf.length)]), keys: [
      { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: program.publicKey, isSigner: false, isWritable: true },
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
    ] }),
  ], [payer, program], 3);
  console.log(`배포 완료: ${sig}`);
  console.log(`https://explorer.solana.com/address/${program.publicKey.toBase58()}?cluster=devnet`);
}
main().catch((e) => { console.error('실패:', e.message); if (e.logs) console.error(e.logs.join('\n')); process.exit(1); });
