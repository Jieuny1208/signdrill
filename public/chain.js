// SignDrill 온체인 프로그램(devnet)을 브라우저에서 직접 호출한다.
//
//   openDrill       관리자: 훈련을 열고 정답표의 해시를 올린다
//   submitResponse  서명자: 자기 훈련용 키로 서명해 응답을 직접 올린다 (관리자를 거치지 않는다)
//   finalizeDrill   관리자: 정답표를 공개한다. 프로그램이 해시와 대조하고 채점한다
//
// 훈련용 키는 이 브라우저에서 만들어 이 브라우저에만 저장한다. 실제 지갑이나 자산과 무관하다.
// 수수료와 계정 임대료는 devnet 전용 수집 키가 낸다. 수집 키는 응답 내용에 서명하지 않는다.
import { COLLECTOR_SECRET } from './collector.js';

export const PROGRAM_ID = 'GqQkCbHqQdytz3dgiJxTeC59kFsZ4VXYDevU6QapeFNR';
export const RPC = 'https://api.devnet.solana.com';
export const explorer = (kind, v) => `https://explorer.solana.com/${kind}/${v}?cluster=devnet`;
const MODE_KEYS = ['summary', 'hash', 'full'];
const DRILL_RENT = 2_100_000;   // 훈련 계정(155바이트) 임대료보다 조금 많게

export function loadWeb3() {
  if (window.solanaWeb3) return Promise.resolve(window.solanaWeb3);
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://cdn.jsdelivr.net/npm/@solana/web3.js@1.98.0/lib/index.iife.min.js';
    el.onload = () => (window.solanaWeb3 ? resolve(window.solanaWeb3) : reject(new Error('라이브러리를 불러오지 못했습니다')));
    el.onerror = () => reject(new Error('라이브러리를 불러오지 못했습니다'));
    document.head.appendChild(el);
  });
}

const cat = (...parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const u32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n >>> 0, true); return b; };
const u64 = (n) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n), true); return b; };
const sha256 = async (bytes) => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
const text = (s) => new TextEncoder().encode(s);

// 비트 i = scenarios.json 의 i번째 유형
export const maliciousMask = (scn) => scn.reduce((m, s, i) => (s.malicious ? m | (1 << i) : m), 0) >>> 0;
export const approvalsMask = (scn, answers) => scn.reduce((m, s, i) => (answers[s.id] === 'approve' ? m | (1 << i) : m), 0) >>> 0;
export const answersFromMask = (scn, mask) => Object.fromEntries(scn.map((s, i) => [s.id, (mask >>> i) & 1 ? 'approve' : 'reject']));

const ERRORS = {
  '0x3': '이미 마감된 훈련입니다.', '0x4': '참여 인원이 한도를 넘었습니다.', '0x7': '제출한 서명자가 임계 인원보다 적어 마감할 수 없습니다.',
  '0x8': '공개한 정답표가 처음 올린 해시와 다릅니다.', '0xa': '이 훈련을 연 관리자 키가 아닙니다.',
};
function explain(e) {
  const m = String(e?.message ?? e) + ' ' + (e?.logs ?? []).join(' ');
  if (/already in use/i.test(m)) return new Error('이 키로는 이미 이 훈련에 제출했습니다.');
  const code = m.match(/custom program error: (0x[0-9a-f]+)/i)?.[1]?.toLowerCase();
  if (code && ERRORS[code]) return new Error(ERRORS[code]);
  return new Error('devnet 거래가 실패했습니다. 잠시 뒤 다시 시도해 주세요.');
}

// 거래를 보내고 확정될 때까지 기다린다. 수수료 지불자는 수집 키다.
async function send(w, ixs, signers) {
  const conn = new w.Connection(RPC, 'confirmed');
  const payer = w.Keypair.fromSecretKey(Uint8Array.from(COLLECTOR_SECRET));
  const tx = new w.Transaction().add(...ixs);
  tx.feePayer = payer.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  tx.sign(payer, ...signers);
  let sig;
  try { sig = await conn.sendRawTransaction(tx.serialize()); } catch (e) { throw explain(e); }
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 800));
    const st = (await conn.getSignatureStatuses([sig])).value[0];
    if (st?.err) throw explain({ message: JSON.stringify(st.err) });
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return sig;
  }
  throw new Error('거래 확정을 확인하지 못했습니다. 잠시 뒤 현황을 새로고침해 주세요.');
}
const collectorKey = (w) => w.Keypair.fromSecretKey(Uint8Array.from(COLLECTOR_SECRET)).publicKey;

// 관리자: 훈련 열기. 정답표(어느 요청이 악성인지)는 salt와 함께 해시해 올리고, 원문은 이 브라우저에만 둔다.
export async function openDrill(scn, threshold) {
  const w = await loadWeb3();
  const admin = w.Keypair.generate();   // 훈련마다 새 관리자 키
  const program = new w.PublicKey(PROGRAM_ID);
  const drillId = BigInt(Date.now());
  const [drill] = w.PublicKey.findProgramAddressSync([text('drill'), admin.publicKey.toBytes(), u64(drillId)], program);
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const mask = maliciousMask(scn);
  const commitment = await sha256(cat(u32(mask), salt));
  const setHash = await sha256(text(scn.map((s) => s.messageHash).join('|')));
  const sig = await send(w, [
    new w.TransactionInstruction({ programId: w.SystemProgram.programId, keys: [   // 수집 키 → 관리자 키로 임대료 송금 (System 명령 2번)
      { pubkey: collectorKey(w), isSigner: true, isWritable: true },
      { pubkey: admin.publicKey, isSigner: false, isWritable: true },
    ], data: cat(u32(2), u64(DRILL_RENT)) }),
    new w.TransactionInstruction({ programId: program, keys: [
      { pubkey: drill, isSigner: false, isWritable: true },
      { pubkey: admin.publicKey, isSigner: true, isWritable: true },
      { pubkey: w.SystemProgram.programId, isSigner: false, isWritable: false },
    ], data: cat(Uint8Array.of(0), u64(drillId), commitment, setHash, Uint8Array.of(scn.length, threshold)) }),
  ], [admin]);
  return { address: drill.toBase58(), threshold, mask, salt: hex(salt), commitment: hex(commitment), admin: [...admin.secretKey], openSig: sig, openedAt: Date.now() };
}

// 서명자: 응답 직접 제출. signerSecret 은 이 브라우저에서 만든 훈련용 키다.
export async function submitResponse(drillAddress, mask, mode, signerSecret) {
  const w = await loadWeb3();
  const signer = w.Keypair.fromSecretKey(Uint8Array.from(signerSecret));
  const program = new w.PublicKey(PROGRAM_ID);
  const drill = new w.PublicKey(drillAddress);
  const [response] = w.PublicKey.findProgramAddressSync([text('response'), drill.toBytes(), signer.publicKey.toBytes()], program);
  return send(w, [new w.TransactionInstruction({ programId: program, keys: [
    { pubkey: drill, isSigner: false, isWritable: true },
    { pubkey: response, isSigner: false, isWritable: true },
    { pubkey: signer.publicKey, isSigner: true, isWritable: false },
    { pubkey: collectorKey(w), isSigner: true, isWritable: true },
    { pubkey: w.SystemProgram.programId, isSigner: false, isWritable: false },
  ], data: cat(Uint8Array.of(3), u32(mask), Uint8Array.of(Math.max(0, MODE_KEYS.indexOf(mode)))) })], [signer]);
}

// 관리자: 마감. 정답표와 salt를 공개하면 프로그램이 처음 올린 해시와 대조한 뒤 채점한다.
export async function finalizeDrill(rec) {
  const w = await loadWeb3();
  const admin = w.Keypair.fromSecretKey(Uint8Array.from(rec.admin));
  return send(w, [new w.TransactionInstruction({ programId: new w.PublicKey(PROGRAM_ID), keys: [
    { pubkey: new w.PublicKey(rec.address), isSigner: false, isWritable: true },
    { pubkey: admin.publicKey, isSigner: true, isWritable: false },
  ], data: cat(Uint8Array.of(2), u32(rec.mask), unhex(rec.salt)) })], [admin]);
}

export async function newTrainingKey() {
  const w = await loadWeb3();
  const k = w.Keypair.generate();
  return { secret: [...k.secretKey], address: k.publicKey.toBase58() };
}

async function rpc(method, params, url = RPC) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
}
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// 훈련 계정 읽기
// 계정 구조: 식별자 8 | admin 32 | drill_id 8 | 정답표 해시 32 | 문제 묶음 해시 32 | 요청 수 | 임계 | 서명자 수 | 마감 | 정답표 4 | 동시 놓침 | 업무 멈춤 | 요청별 승인 수 32
export async function fetchDrill(address) {
  const v = (await rpc('getAccountInfo', [address, { encoding: 'base64', commitment: 'confirmed' }]))?.value;
  if (!v) throw new Error('계정을 찾지 못했습니다');
  const b = b64(v.data[0]);
  if (b.length !== 155 || new TextDecoder().decode(b.slice(0, 8)) !== 'sdDrill1') throw new Error('SignDrill 훈련 계정이 아닙니다');
  const n = b[112];
  return { owner: v.owner, commitment: hex(b.slice(48, 80)), numScenarios: n, threshold: b[113], signerCount: b[114], finalized: b[115] === 1,
    maliciousMask: new DataView(b.buffer).getUint32(116, true), breached: b[120], stalled: b[121], approvals: [...b.slice(122, 122 + n)] };
}

// 이 훈련의 응답 계정 전부 읽기
// 계정 구조: 식별자 8 | drill 32 | 서명자 공개키(또는 가명 해시) 32 | 승인 비트 4 | 표시 방식 | bump
export async function fetchResponses(address) {
  const w = await loadWeb3();
  const list = await rpc('getProgramAccounts', [PROGRAM_ID, { encoding: 'base64', commitment: 'confirmed',
    filters: [{ dataSize: 78 }, { memcmp: { offset: 8, bytes: address } }] }]);
  return list.map((x) => {
    const b = b64(x.account.data[0]);
    const self = new TextDecoder().decode(b.slice(0, 8)) === 'sdResp02';   // 서명자가 직접 서명해 낸 응답
    return { account: x.pubkey, self, signer: self ? new w.PublicKey(b.slice(40, 72)).toBase58() : hex(b.slice(40, 48)),
      mask: new DataView(b.buffer).getUint32(72, true), mode: MODE_KEYS[b[76]] ?? 'summary' };
  }).sort((a, b) => (a.signer < b.signer ? -1 : 1));
}

// Squads v4 멀티시그 계정에서 승인 임계 인원과 서명자 수를 읽는다. 주소만 읽고 지갑은 연결하지 않는다.
// 계정 구조: 식별자 8 | create_key 32 | config_authority 32 | threshold u16 | time_lock u32 | 거래 번호 8 | 8 | rent_collector(선택) | bump | 구성원 목록(공개키 32 + 권한 1)
const SQUADS_V4 = 'SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf';
export async function fetchSquads(address) {
  const nets = [['mainnet', 'https://solana-rpc.publicnode.com'], ['mainnet', 'https://api.mainnet-beta.solana.com'], ['devnet', RPC]];
  let reached = false;
  for (const [net, url] of nets) {
    let v;
    try { v = (await rpc('getAccountInfo', [address, { encoding: 'base64' }], url))?.value; reached = true; } catch { continue; }
    if (!v) continue;
    if (v.owner !== SQUADS_V4) throw new Error('Squads v4 멀티시그 계정이 아닙니다');
    const b = b64(v.data[0]), dv = new DataView(b.buffer);
    let o = 94; o += b[o] === 1 ? 33 : 1; o += 1;   // rent_collector, bump
    const n = dv.getUint32(o, true); o += 4;
    let voters = 0;
    for (let i = 0; i < n; i++) if (b[o + i * 33 + 32] & 2) voters++;   // 권한 비트 2 = 승인(Vote)
    return { net, threshold: dv.getUint16(72, true), members: n, voters };
  }
  throw new Error(reached ? '이 주소의 계정을 찾지 못했습니다' : '네트워크에 연결하지 못했습니다');
}
