// 이미 배포한 프로그램을 새 빌드(.so)로 교체한다. 프로그램 주소는 그대로 남는다.
//   node scripts/upgrade-program.mjs <signdrill.so>
// 업그레이드 권한 키: .devnet-keypair.json (devnet 전용, 저장소에 올리지 않는다)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction,
  SYSVAR_RENT_PUBKEY, SYSVAR_CLOCK_PUBKEY, sendAndConfirmTransaction, ComputeBudgetProgram,
} from '@solana/web3.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const PROGRAM_ID = new PublicKey('GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR');
const RPC = process.env.SOLANA_RPC ?? 'https://api.devnet.solana.com';
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BUFFER_META = 37, PROGRAMDATA_META = 45, CHUNK = 900;

async function main() {
  const soPath = process.argv[2];
  if (!soPath) throw new Error('사용법: upgrade-program.mjs <signdrill.so>');
  const elf = readFileSync(soPath);
  if (elf.readUInt32BE(0) !== 0x7f454c46) throw new Error('ELF 파일이 아닙니다: ' + soPath);
  const conn = new Connection(RPC, 'confirmed');
  const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path.join(root, '.devnet-keypair.json'), 'utf8'))));
  const [programData] = PublicKey.findProgramAddressSync([PROGRAM_ID.toBuffer()], LOADER);
  const send = async (ixs, signers, tries = 6) => {
    for (let t = 1; ; t++) {
      try { return await sendAndConfirmTransaction(conn, new Transaction().add(...ixs), signers, { commitment: 'confirmed' }); }
      catch (e) { if (t >= tries) throw e; console.log(`  재시도 ${t}: ${String(e.message).slice(0, 90)}`); await sleep(2500 * t); }
    }
  };

  // 1. 새 빌드가 지금 할당된 공간보다 크면 프로그램 데이터 계정을 늘린다
  const pd = await conn.getAccountInfo(programData);
  if (!pd) throw new Error('프로그램 데이터 계정이 없습니다');
  const capacity = pd.data.length - PROGRAMDATA_META;
  console.log(`새 빌드 ${elf.length}바이트 · 현재 공간 ${capacity}바이트`);
  if (elf.length > capacity) {
    const add = Math.max(elf.length - capacity, 10_240);
    const tryExtend = (ix) => send([ix], [payer], 2);
    try {
      await tryExtend(new TransactionInstruction({ programId: LOADER, data: Buffer.concat([u32(9), u32(add)]), keys: [   // ExtendProgramChecked
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: PROGRAM_ID, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      ] }));
    } catch (e) {
      console.log('  ExtendProgramChecked 실패, ExtendProgram으로 다시 시도:', String(e.message).slice(0, 100));
      await tryExtend(new TransactionInstruction({ programId: LOADER, data: Buffer.concat([u32(6), u32(add)]), keys: [    // ExtendProgram
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: PROGRAM_ID, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
      ] }));
    }
    console.log(`공간 ${add}바이트 추가`);
    await sleep(2000);
  }

  // 2. 버퍼 계정에 새 빌드를 쓴다
  const buffer = Keypair.generate();
  await send([
    SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: buffer.publicKey,
      lamports: await conn.getMinimumBalanceForRentExemption(BUFFER_META + elf.length), space: BUFFER_META + elf.length, programId: LOADER }),
    new TransactionInstruction({ programId: LOADER, data: u32(0), keys: [
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: false },
    ] }),
  ], [payer, buffer]);
  console.log(`버퍼 ${buffer.publicKey.toBase58()} 생성`);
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

  // 3. 교체 (Upgrade). 버퍼에 남은 임대료는 지불자에게 돌아온다
  const sig = await send([
    ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }),
    new TransactionInstruction({ programId: LOADER, data: u32(3), keys: [
      { pubkey: programData, isSigner: false, isWritable: true },
      { pubkey: PROGRAM_ID, isSigner: false, isWritable: true },
      { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
      { pubkey: payer.publicKey, isSigner: false, isWritable: true },
      { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
      { pubkey: payer.publicKey, isSigner: true, isWritable: false },
    ] }),
  ], [payer], 3);
  console.log(`교체 완료: ${sig}`);
  console.log(`https://explorer.solana.com/tx/${sig}?cluster=devnet`);
}
main().catch((e) => { console.error('실패:', e.message); if (e.logs) console.error(e.logs.join('\n')); process.exit(1); });
