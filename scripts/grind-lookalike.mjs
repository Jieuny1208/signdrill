// 앞 4자·뒤 3자가 같은 주소 쌍을 찾는다(생일 충돌). 씨앗이 고정이라 결과가 재현된다.
// 찾은 번호를 gen-scenarios.mjs 의 LOOKALIKE 상수에 적는다.
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto';
import bs58 from 'bs58';
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
export const seedOf = (i) => createHash('sha256').update(`signdrill:lookalike:${i}`).digest();
const addrOf = (i) => {
  const pub = createPublicKey(createPrivateKey({ key: Buffer.concat([PKCS8, seedOf(i)]), format: 'der', type: 'pkcs8' }));
  return bs58.encode(pub.export({ format: 'der', type: 'spki' }).subarray(12));
};
if (process.argv[1].endsWith('grind-lookalike.mjs')) {
  const seen = new Map(); const t0 = Date.now();
  for (let i = 0; i < 12_000_000; i++) {
    const a = addrOf(i); if (a.length !== 44) continue;
    const k = a.slice(0, 4) + a.slice(-3);
    const j = seen.get(k);
    if (j !== undefined) { console.log(JSON.stringify({ a: j, b: i, addrA: addrOf(j), addrB: a, tried: i, sec: (Date.now() - t0) / 1000 })); process.exit(0); }
    seen.set(k, i);
    if (i % 500000 === 0 && i) console.error(i, (Date.now() - t0) / 1000);
  }
  console.log('not found'); process.exit(1);
}
